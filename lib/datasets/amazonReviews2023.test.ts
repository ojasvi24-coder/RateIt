import { gzipSync } from "zlib";
import { Readable } from "stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AMAZON_CATEGORY_MAP,
  mapAmazonRowToRetailRow,
  streamAmazonCategory,
  streamGzipJsonl,
  type AmazonMetaRow,
  type AmazonReviewRow,
  type JoinedAmazonRow,
} from "./amazonReviews2023";

function gzipJsonlResponse(rows: unknown[]): Response {
  const body = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  const gzipped = gzipSync(Buffer.from(body, "utf-8"));
  const webStream = Readable.toWeb(Readable.from([gzipped])) as ReadableStream;
  return new Response(webStream, { status: 200 });
}

describe("streamGzipJsonl", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("yields parsed rows from a real gzipped JSONL stream", async () => {
    const rows = [{ a: 1 }, { a: 2 }, { a: 3 }];
    vi.spyOn(global, "fetch").mockResolvedValue(gzipJsonlResponse(rows));

    const results: unknown[] = [];
    for await (const row of streamGzipJsonl("https://example.com/fake.jsonl.gz", { rowLimit: 10 })) {
      results.push(row);
    }
    expect(results).toEqual(rows);
  });

  it("stops early once rowLimit is reached, not reading the rest of the file", async () => {
    const rows = [{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }, { a: 5 }];
    vi.spyOn(global, "fetch").mockResolvedValue(gzipJsonlResponse(rows));

    const results: unknown[] = [];
    for await (const row of streamGzipJsonl("https://example.com/fake.jsonl.gz", { rowLimit: 2 })) {
      results.push(row);
    }
    expect(results).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("throws on a non-ok response", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
    const iterate = async () => {
      const generator = streamGzipJsonl("https://example.com/missing.jsonl.gz", { rowLimit: 10 });
      await generator.next();
    };
    await expect(iterate()).rejects.toThrow(/404/);
  });

  it("retries from scratch, skipping already-yielded rows, after a mid-stream network failure", async () => {
    const rows = [{ a: 1 }, { a: 2 }, { a: 3 }];
    let callCount = 0;
    vi.spyOn(global, "fetch").mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // Simulate a connection that dies partway through, e.g. UND_ERR_SOCKET.
        return Promise.reject(new Error("socket hang up"));
      }
      return Promise.resolve(gzipJsonlResponse(rows));
    });

    const results: unknown[] = [];
    for await (const row of streamGzipJsonl("https://example.com/fake.jsonl.gz", { rowLimit: 10 })) {
      results.push(row);
    }
    expect(results).toEqual(rows);
    expect(callCount).toBe(2);
  });

  it("retries after a raw stream-level error (observed live: UND_ERR_SOCKET), not just a rejected fetch", async () => {
    const rows = [{ a: 1 }, { a: 2 }];
    const goodGzipped = gzipSync(Buffer.from(rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf-8"));

    let callCount = 0;
    vi.spyOn(global, "fetch").mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // A ReadableStream whose source errors after the fetch already resolved: this is
        // what a mid-download dropped connection looks like, not a rejected fetch promise.
        const erroringStream = new ReadableStream({
          start(controller) {
            controller.error(new Error("socket hang up"));
          },
        });
        return Promise.resolve(new Response(erroringStream, { status: 200 }));
      }
      const webStream = Readable.toWeb(Readable.from([goodGzipped])) as ReadableStream;
      return Promise.resolve(new Response(webStream, { status: 200 }));
    });

    const results: unknown[] = [];
    for await (const row of streamGzipJsonl("https://example.com/fake.jsonl.gz", { rowLimit: 10 })) {
      results.push(row);
    }
    expect(results).toEqual(rows);
    expect(callCount).toBe(2);
  });

  it("gives up after exhausting retries on a persistently failing fetch", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(new Error("socket hang up"));
    const iterate = async () => {
      const generator = streamGzipJsonl("https://example.com/fake.jsonl.gz", { rowLimit: 10 });
      await generator.next();
    };
    await expect(iterate()).rejects.toThrow(/socket hang up/);
  });

  it("skips a malformed line without failing the whole stream", async () => {
    const body = '{"a":1}\nnot json\n{"a":2}\n';
    const gzipped = gzipSync(Buffer.from(body, "utf-8"));
    const webStream = Readable.toWeb(Readable.from([gzipped])) as ReadableStream;
    vi.spyOn(global, "fetch").mockResolvedValue(new Response(webStream, { status: 200 }));

    const results: unknown[] = [];
    for await (const row of streamGzipJsonl("https://example.com/fake.jsonl.gz", { rowLimit: 10 })) {
      results.push(row);
    }
    expect(results).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

describe("streamAmazonCategory", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("joins review rows to meta rows by parent_asin and reports unmatched skips", async () => {
    const metaRows: AmazonMetaRow[] = [
      { parent_asin: "B001", title: "Matched Product", price: 19.99, images: [{ large: "https://x/img.jpg" }] },
    ];
    const reviewRows: AmazonReviewRow[] = [
      { text: "Great fit", parent_asin: "B001", asin: "B001" },
      { text: "No meta for this one", parent_asin: "B999", asin: "B999" },
    ];

    vi.spyOn(global, "fetch").mockImplementation((url) => {
      const urlStr = String(url);
      if (urlStr.includes("meta_categories")) return Promise.resolve(gzipJsonlResponse(metaRows));
      return Promise.resolve(gzipJsonlResponse(reviewRows));
    });

    const result = await streamAmazonCategory("All_Beauty", { metaPrefixLimit: 100, reviewLimit: 10 });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].review.parent_asin).toBe("B001");
    expect(result.reviewRowsSkippedNoMetaMatch).toBe(1);
    expect(result.reviewRowsScanned).toBe(2);
    expect(result.metaRowsScanned).toBe(1);
  });
});

describe("mapAmazonRowToRetailRow", () => {
  function joined(overrides: { meta?: Partial<AmazonMetaRow>; review?: Partial<AmazonReviewRow> } = {}): JoinedAmazonRow {
    return {
      meta: {
        parent_asin: "B001",
        title: "Test Product",
        store: "Test Brand",
        price: 29.99,
        images: [{ large: "https://m.media-amazon.com/images/I/test.jpg" }],
        average_rating: 4.5,
        rating_number: 100,
        ...overrides.meta,
      },
      review: {
        text: "This worked really well for me.",
        parent_asin: "B001",
        asin: "B001",
        rating: 5,
        helpful_vote: 3,
        verified_purchase: true,
        timestamp: 1_600_000_000_000,
        ...overrides.review,
      },
    };
  }

  it("maps a well-formed first row into a RetailRow with a create block", () => {
    const result = mapAmazonRowToRetailRow(joined(), 0, "Electronics", true);
    expect(result.skipReason).toBeUndefined();
    expect(result.row).not.toBeNull();
    expect(result.row?.create).toBeDefined();
    expect(result.row?.create?.category).toBe(AMAZON_CATEGORY_MAP.Electronics);
    expect(result.row?.create?.priceAmountCents).toBe(2999);
    expect(result.row?.verifiedPurchase).toBe(true);
    expect(result.row?.helpfulVotes).toBe(3);
  });

  it("omits the create block for a non-first row of the same listing", () => {
    const result = mapAmazonRowToRetailRow(joined(), 1, "Electronics", false);
    expect(result.row?.create).toBeUndefined();
    expect(result.row?.identifierValue).toBe("B001");
  });

  it("skips a row with no positive price", () => {
    const result = mapAmazonRowToRetailRow(joined({ meta: { price: null } }), 0, "Electronics", true);
    expect(result.row).toBeNull();
    expect(result.skipReason).toBe("no_positive_price");
  });

  it("skips a row with no real image", () => {
    const result = mapAmazonRowToRetailRow(joined({ meta: { images: [] } }), 0, "Electronics", true);
    expect(result.row).toBeNull();
    expect(result.skipReason).toBe("no_real_image");
  });

  it("skips every row of a listing that fails the gate, not just the first", () => {
    const failing = joined({ meta: { price: null } });
    const first = mapAmazonRowToRetailRow(failing, 0, "Electronics", true);
    const second = mapAmazonRowToRetailRow(failing, 1, "Electronics", false);
    expect(first.row).toBeNull();
    expect(second.row).toBeNull();
    expect(second.skipReason).toBe("no_positive_price");
  });

  it("skips an unmapped category", () => {
    const result = mapAmazonRowToRetailRow(joined(), 0, "Gift_Cards", true);
    expect(result.row).toBeNull();
    expect(result.skipReason).toBe("unmapped_category");
  });

  it("skips empty review text", () => {
    const result = mapAmazonRowToRetailRow(joined({ review: { text: "   " } }), 0, "Electronics", true);
    expect(result.row).toBeNull();
    expect(result.skipReason).toBe("empty_text");
  });
});
