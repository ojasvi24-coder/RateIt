import { describe, expect, it } from "vitest";
import {
  CURATED_SOURCE_PLANS,
  MIN_CURATED_REVIEWS,
  cleanReviewText,
  pickReviews,
  selectProducts,
  toCandidateMeta,
  toCuratedReview,
  toJoinedRows,
  type CuratedProduct,
  type CuratedReview,
} from "./amazonCurated";
import { mapAmazonRowToRetailRow } from "./amazonReviews2023";

function review(i: number, extra: Partial<CuratedReview> = {}): CuratedReview {
  return { parent_asin: "P1", asin: "A1", timestamp: 1_600_000_000_000 + i, rating: 4, text: `Review number ${i} `.repeat(6), ...extra };
}

function product(asin: string, reviewCount: number, leaf: string, ratingNumber = 100): CuratedProduct {
  return {
    siteCategory: "electronics",
    amazonCategory: "Electronics",
    meta: {
      parent_asin: asin,
      title: `Product ${asin}`,
      price: 19.99,
      rating_number: ratingNumber,
      categories: ["Electronics", leaf],
      images: [{ large: "https://m.media-amazon.com/images/I/x.jpg" }],
    },
    reviews: Array.from({ length: reviewCount }, (_, i) => review(i, { parent_asin: asin })),
  };
}

describe("routing", () => {
  const route = (amazon: string, crumbs: string[]) =>
    CURATED_SOURCE_PLANS.find((p) => p.amazonCategory === amazon)!.route(crumbs);

  it("sends real headphones to headphones and headphone cases to electronics", () => {
    expect(route("Electronics", ["Electronics", "Headphones, Earbuds & Accessories", "Headphones & Earbuds", "Earbud Headphones"])).toBe("headphones");
    expect(route("Electronics", ["Electronics", "Headphones, Earbuds & Accessories", "Cases"])).toBe("electronics");
  });

  it("sends running shoes to running_shoes but running pants to clothing", () => {
    expect(route("Clothing_Shoes_and_Jewelry", ["Clothing, Shoes & Jewelry", "Women", "Shoes", "Athletic", "Running", "Road Running"])).toBe("running_shoes");
    expect(route("Clothing_Shoes_and_Jewelry", ["Clothing, Shoes & Jewelry", "Sport Specific Clothing", "Running", "Men", "Pants"])).toBe("clothing_accessories");
  });
});

describe("toCandidateMeta", () => {
  const base = {
    parent_asin: "P1",
    title: "Thing",
    price: "$12.50",
    rating_number: 500,
    images: [{ large: "https://m.media-amazon.com/a.jpg" }],
  };

  it("keeps a priced, photographed, popular listing and parses the price", () => {
    expect(toCandidateMeta(base, 200)?.price).toBe(12.5);
  });

  it("rejects missing price, missing image, or too few ratings", () => {
    expect(toCandidateMeta({ ...base, price: null }, 200)).toBeNull();
    expect(toCandidateMeta({ ...base, price: "None" }, 200)).toBeNull();
    expect(toCandidateMeta({ ...base, images: [] }, 200)).toBeNull();
    expect(toCandidateMeta({ ...base, rating_number: 50 }, 200)).toBeNull();
  });
});

describe("review cleanup and picking", () => {
  it("turns <br /> into newlines and drops too-short text", () => {
    expect(cleanReviewText("Great.<br /><br />Really.")).toBe("Great.\n\nReally.");
    expect(toCuratedReview({ parent_asin: "P1", text: "Great!" })).toBeNull();
  });

  it("prefers helpful, then verified, reviews", () => {
    const picked = pickReviews([review(1), review(2, { helpful_vote: 9 }), review(3, { verified_purchase: true })], 2);
    expect(picked.map((r) => r.timestamp)).toEqual([1_600_000_000_002, 1_600_000_000_003]);
  });
});

describe("selectProducts", () => {
  it(`drops products under ${MIN_CURATED_REVIEWS} reviews and orders by review count`, () => {
    const picked = selectProducts([product("A", 4, "Cases"), product("B", 6, "Cases"), product("C", 9, "Cables")], 10, 10);
    expect(picked.map((p) => p.meta.parent_asin)).toEqual(["C", "B"]);
  });

  it("caps one leaf type, then backfills when there is room left", () => {
    const pool = [product("A", 9, "Cases"), product("B", 8, "Cases"), product("C", 7, "Cases"), product("D", 6, "Cables")];
    expect(selectProducts(pool, 3, 1).map((p) => p.meta.parent_asin)).toEqual(["A", "D", "B"]);
  });
});

describe("toJoinedRows + mapAmazonRowToRetailRow", () => {
  it("produces stageable rows in the routed site category with price and images", () => {
    const rows = toJoinedRows(product("P9", 5, "Earbud Headphones"));
    const first = mapAmazonRowToRetailRow(rows[0], 0, "Electronics", true, "headphones");
    expect(first.row?.create?.category).toBe("headphones");
    expect(first.row?.create?.priceAmountCents).toBe(1999);
    expect(first.row?.create?.images?.length).toBe(1);
    const second = mapAmazonRowToRetailRow(rows[1], 1, "Electronics", false, "headphones");
    expect(second.row?.create).toBeUndefined();
    expect(second.row?.identifierValue).toBe("P9");
  });
});
