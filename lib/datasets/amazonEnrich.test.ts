import { describe, expect, it } from "vitest";
import {
  TopReviews,
  isPlausibleAsin,
  matchReview,
  metaImageUrls,
  parseMetaPriceCents,
  peekAsins,
  titlesAgree,
  type TargetProduct,
} from "./amazonEnrich";
import type { AmazonReviewRow } from "./amazonReviews2023";

const product = (id: string, identifier: string): TargetProduct => ({
  productId: id,
  slug: id,
  name: id,
  category: "electronics",
  identifier,
});

describe("peekAsins", () => {
  it("reads the real keys from a dataset line", () => {
    const line =
      '{"rating": 1.0, "title": "x", "text": "no", "images": [], "asin": "B07N69T6TM", "parent_asin": "B000000001", "user_id": "U", "timestamp": 1, "helpful_vote": 0, "verified_purchase": true}';
    expect(peekAsins(line)).toEqual({ parentAsin: "B000000001", asin: "B07N69T6TM" });
  });

  it("is not fooled by key-like text inside a review (it is JSON-escaped)", () => {
    const line =
      '{"text": "he wrote \\"parent_asin\\": \\"B0FAKEFAKE\\"", "asin": "B000000002", "parent_asin": "B000000003"}';
    expect(peekAsins(line).parentAsin).toBe("B000000003");
  });
});

describe("matchReview", () => {
  const targets = new Map([
    ["B000000001", product("parentProduct", "B000000001")],
    ["B000000009", product("childProduct", "B000000009")],
  ]);

  it("matches every variant when we hold the parent asin", () => {
    const m = matchReview({ parentAsin: "B000000001", asin: "B000000002" }, targets);
    expect(m?.target.productId).toBe("parentProduct");
    expect(m?.mode).toBe("parent");
  });

  it("matches only the exact variant when we hold a child asin", () => {
    expect(matchReview({ parentAsin: "B000000005", asin: "B000000009" }, targets)?.mode).toBe("exact_variant");
    expect(matchReview({ parentAsin: "B000000005", asin: "B000000008" }, targets)).toBeNull();
  });

  it("prefers the exact variant and reports the conflict when two products overlap", () => {
    const m = matchReview({ parentAsin: "B000000001", asin: "B000000009" }, targets);
    expect(m?.target.productId).toBe("childProduct");
    expect(m?.ambiguous).toBe(true);
  });

  it("returns null for an unknown listing", () => {
    expect(matchReview({ parentAsin: "B000000777", asin: "B000000777" }, targets)).toBeNull();
  });
});

describe("titlesAgree", () => {
  it("accepts the same product with extra marketing words", () => {
    expect(titlesAgree("Bowers & Wilkins P7 Wired Over Ear Headphones", "Bowers & Wilkins P7 Wired Over Ear Headphones, Black").compatible).toBe(true);
    expect(titlesAgree("Everest Elite 700 Around-Ear Wireless Headphones (White)", "JBL Everest Elite 700 NXTGen Noise-Canceling Bluetooth Around-Ear Headphones (White)").compatible).toBe(true);
  });

  it("rejects a different model number or generation", () => {
    expect(titlesAgree("Sony WH-1000XM4 Wireless Headphones", "Sony WH-1000XM5 Wireless Headphones").compatible).toBe(false);
    expect(titlesAgree("XPS 8920 Tower Desktop Computer", "Dell XPS 8940 Tower Desktop (Silver)").reason).toBe("model_number_mismatch");
    expect(titlesAgree("Echo Dot 3rd Gen Smart Speaker", "Echo Dot 4th Gen Smart Speaker").compatible).toBe(false);
  });

  it("allows a long retailer SKU that our shorter title omits", () => {
    expect(titlesAgree("XPS 8920 Tower Desktop Computer", "Dell XPS 8920 XPS8920-7529SLV-PUS Tower Desktop (Silver)").compatible).toBe(true);
  });

  it("rejects an unrelated product and a missing title", () => {
    expect(titlesAgree("Travel RockStar 3-in-1 Wall Charger", "Belkin USB Power Strip Surge Protector").compatible).toBe(false);
    expect(titlesAgree("Anything", undefined).reason).toBe("missing_title");
  });
});

describe("metadata helpers", () => {
  it("parses prices and rejects zero, null and junk", () => {
    expect(parseMetaPriceCents(54.95)).toBe(5495);
    expect(parseMetaPriceCents("$1,299.00")).toBe(129900);
    expect(parseMetaPriceCents(0)).toBeNull();
    expect(parseMetaPriceCents(null)).toBeNull();
    expect(parseMetaPriceCents("from $")).toBeNull();
  });

  it("collects unique https image urls, preferring large", () => {
    expect(
      metaImageUrls({
        parent_asin: "B000000001",
        images: [
          { thumb: "https://m.media-amazon.com/images/I/a_t.jpg", large: "https://m.media-amazon.com/images/I/a.jpg" },
          { large: "https://m.media-amazon.com/images/I/a.jpg" },
          { large: "ftp://bad" },
        ],
      }),
    ).toEqual(["https://m.media-amazon.com/images/I/a.jpg"]);
  });

  it("recognises plain ASINs only", () => {
    expect(isPlausibleAsin("B07JW9H4J1")).toBe(true);
    expect(isPlausibleAsin("TESTASIN-1794394026957")).toBe(false);
  });
});

describe("TopReviews", () => {
  const review = (n: number): AmazonReviewRow => ({ text: `review ${n}`, parent_asin: "B000000001" });
  const cand = (n: number, score: number, normalized = `review ${n}`) => ({ row: review(n), score, normalized });

  it("keeps the best N by score and drops the rest", () => {
    const top = new TopReviews(2);
    top.add(cand(1, 1.0));
    top.add(cand(2, 1.5));
    top.add(cand(3, 1.2));
    top.add(cand(4, 0.5));
    expect(top.result().map((c) => c.row.text)).toEqual(["review 2", "review 3"]);
  });

  it("skips text already on file or already selected", () => {
    const top = new TopReviews(5, ["review 9"]);
    expect(top.add(cand(9, 2))).toBe("duplicate_text");
    expect(top.add(cand(1, 1))).toBe("added");
    expect(top.add(cand(1, 1))).toBe("duplicate_text");
    expect(top.result()).toHaveLength(1);
  });

  it("takes nothing when the per-product budget is already used", () => {
    const top = new TopReviews(0);
    expect(top.add(cand(1, 2))).toBe("below_cutoff");
    expect(top.result()).toEqual([]);
  });
});
