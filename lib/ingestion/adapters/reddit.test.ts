import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The SSRF guard inside fetchRaw does a real DNS lookup as part of its defense-in-depth
// check (see lib/security/ssrf.ts); mocked here so this suite never depends on real
// network access, same as the Reddit HTTP calls mocked below.
vi.mock("dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "151.101.1.140", family: 4 }]),
}));

import { prisma } from "@/lib/db";
import { redditAdapter, RedditFetchError } from "./reddit";
import { ConcurrentImportError, runIngestion, SourceNotPermittedError } from "@/lib/ingestion/engine";

// Integration tests against the real seeded database (same convention as
// lib/matching/index.test.ts), but the Reddit network layer is always mocked: no test
// here makes a real request to reddit.com. Everything this suite creates is cleaned up
// in afterAll so it never shows up in the running app's product counts or search results.

const TEST_SLUG = `test-reddit-collector-${Date.now()}`;

function commentsPayload(opts: { selftext?: string; comments?: { id: string; body: string }[] }) {
  const post = {
    kind: "Listing",
    data: {
      children: [
        {
          kind: "t3",
          data: {
            id: "abc123",
            name: "t3_abc123",
            title: "Test post",
            selftext: opts.selftext ?? "",
            permalink: "/r/test/comments/abc123/test_post/",
            created_utc: 1700000000,
            author: "test_poster",
          },
        },
      ],
    },
  };
  const comments = {
    kind: "Listing",
    data: {
      children: (opts.comments ?? []).map((c) => ({
        kind: "t1",
        data: {
          id: c.id,
          name: `t1_${c.id}`,
          body: c.body,
          permalink: `/r/test/comments/abc123/test_post/${c.id}/`,
          created_utc: 1700000001,
          author: "test_commenter",
        },
      })),
    },
  };
  return [post, comments];
}

function mockFetchFor(payload: unknown) {
  return vi.fn(async (input: string | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/api/v1/access_token")) {
      return new Response(JSON.stringify({ access_token: "fake-token", expires_in: 3600 }), { status: 200 });
    }
    if (url.includes("/comments/")) {
      return new Response(JSON.stringify(payload), { status: 200 });
    }
    throw new Error(`Unexpected fetch to ${url}`);
  });
}

beforeAll(async () => {
  process.env.REDDIT_CLIENT_ID = "test-client-id";
  process.env.REDDIT_CLIENT_SECRET = "test-client-secret";
  process.env.REDDIT_USER_AGENT = "rateit:test:v1 (by /u/test)";
  await prisma.product.create({
    data: {
      slug: TEST_SLUG,
      category: "headphones",
      name: "Test Collector Product",
      brand: "Test",
      summary: "Throwaway product for reddit adapter tests, deleted in afterAll.",
      status: "draft",
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const TEST_SOURCE_REFS = ["empty-case", "dup-case", "concurrent-case"];

afterAll(async () => {
  await prisma.review.deleteMany({ where: { product: { slug: TEST_SLUG } } });
  await prisma.product.delete({ where: { slug: TEST_SLUG } }).catch(() => {});
  // IngestionRun rows are not scoped to a product (sourceRef is the only identifying
  // field), so they are not caught by the product cascade above; delete them explicitly
  // so a local `npm test` run never leaves test noise in /admin's "Recent ingestion
  // runs" list between real, production-relevant runs.
  await prisma.ingestionRun.deleteMany({ where: { sourceRef: { in: TEST_SOURCE_REFS } } });
});

describe("redditAdapter.fetchRaw", () => {
  it("imports a post and its comments as forum reviews with no fabricated rating", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetchFor(
        commentsPayload({
          selftext: "My honest thoughts on this product.",
          comments: [{ id: "c1", body: "Great bass, meh battery." }],
        }),
      ),
    );

    const rows = await redditAdapter.fetchRaw({
      postUrl: "https://www.reddit.com/r/test/comments/abc123/test_post/",
      productId: TEST_SLUG,
    });

    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.rating).toBeUndefined();
      expect(row.sourceType).toBe("forum");
    }
  });

  it("rejects a non-reddit host before any network call (SSRF boundary)", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await expect(
      redditAdapter.fetchRaw({ postUrl: "https://evil.example.com/comments/abc123/x", productId: TEST_SLUG }),
    ).rejects.toThrow(RedditFetchError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects a reddit.com lookalike host", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await expect(
      redditAdapter.fetchRaw({
        postUrl: "https://reddit.com.evil.com/comments/abc123/x",
        productId: TEST_SLUG,
      }),
    ).rejects.toThrow(RedditFetchError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("surfaces a failed Reddit API request without producing fake data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/v1/access_token")) {
          return new Response(JSON.stringify({ access_token: "fake-token", expires_in: 3600 }), { status: 200 });
        }
        return new Response("server error", { status: 500 });
      }),
    );

    await expect(
      redditAdapter.fetchRaw({
        postUrl: "https://www.reddit.com/r/test/comments/abc123/test_post/",
        productId: TEST_SLUG,
      }),
    ).rejects.toThrow(RedditFetchError);

    const reviewCount = await prisma.review.count({ where: { product: { slug: TEST_SLUG } } });
    expect(reviewCount).toBe(0);
  });
});

describe("runIngestion with Reddit rows", () => {
  it("handles an empty post (no comments, no selftext) as a clean success with zero items", async () => {
    vi.stubGlobal("fetch", mockFetchFor(commentsPayload({})));
    const rows = await redditAdapter.fetchRaw({
      postUrl: "https://www.reddit.com/r/test/comments/abc123/test_post/",
      productId: TEST_SLUG,
    });
    expect(rows).toHaveLength(0);

    const summary = await runIngestion("reddit", rows, { sourceRef: "empty-case" });
    expect(summary.status).toBe("success");
    expect(summary.itemsFound).toBe(0);
  });

  it("makes a duplicate import a safe no-op", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetchFor(
        commentsPayload({
          selftext: "Duplicate test selftext.",
          comments: [{ id: "dup1", body: "Duplicate test comment." }],
        }),
      ),
    );
    const rows = await redditAdapter.fetchRaw({
      postUrl: "https://www.reddit.com/r/test/comments/abc123/test_post/",
      productId: TEST_SLUG,
    });

    const first = await runIngestion("reddit", rows, { sourceRef: "dup-case" });
    expect(first.itemsImported).toBe(2);

    const second = await runIngestion("reddit", rows, { sourceRef: "dup-case" });
    expect(second.itemsImported).toBe(0);
    expect(second.itemsDuplicate).toBe(2);
    expect(second.status).toBe("success");
  });

  it("rejects a second run for the same sourceRef while one is already in flight", async () => {
    await prisma.ingestionRun.create({
      data: { adapter: "reddit", status: "running", itemsFound: 0, sourceRef: "concurrent-case" },
    });
    await expect(runIngestion("reddit", [], { sourceRef: "concurrent-case" })).rejects.toThrow(
      ConcurrentImportError,
    );
    // Cleaned up for all three sourceRefs in this file's afterAll, not here.
  });

  it("refuses to store content for a provider whose source rule disallows storage", async () => {
    // "amazon" is seeded with storageAllowed: false (no credentials, never connected).
    // This confirms the engine itself enforces that, not just the stub adapter's throw.
    await expect(
      runIngestion("amazon", [
        { product: { slug: TEST_SLUG }, text: "should never be stored", sourceType: "marketplace", sourceName: "x" },
      ]),
    ).rejects.toThrow(SourceNotPermittedError);

    const reviewCount = await prisma.review.count({ where: { sourceProvider: "amazon" } });
    expect(reviewCount).toBe(0);
  });
});

