import { describe, expect, it } from "vitest";
import { buildFactRows, compareHighlights } from "./compareRows";
import type { AggregateRating, Product } from "./types";

function product(id: string, over: Partial<Product> = {}): Product {
  return {
    id,
    name: `Product ${id}`,
    brand: `Brand ${id}`,
    priceText: null,
    summary: "",
    category: "electronics",
    subcategory: null,
    status: "published",
    specs: null,
    images: [],
    dataOrigin: "real_import",
    availabilityCountry: "US",
    priceCurrency: "USD",
    priceAmountCents: 2000,
    // Checked today, so the price is current. A test below makes a stale one.
    priceObservedAt: new Date().toISOString(),
    retailerRatingAverage: null,
    retailerRatingCount: null,
    retailerRatingSource: null,
    retailerRatingObservedAt: null,
    ...over,
  };
}
const rating = (average: number | null, totalReviews: number, sampleSize = totalReviews): AggregateRating => ({ average, sampleSize, totalReviews });

describe("buildFactRows", () => {
  it("lists the headline facts first, then specs from every product, with Not stated for gaps", () => {
    const a = product("a", { specs: { Weight: "1 lb" } });
    const b = product("b", { specs: { Color: "Black" } });
    const rows = buildFactRows([a, b], { a: rating(4.5, 10), b: rating(4, 7) });
    expect(rows.filter((r) => r.group === "glance").map((r) => r.label)).toEqual(["Price", "Brand", "Retailer rating", "Reviews on file"]);
    expect(rows.find((r) => r.label === "Reviews on file")?.values).toEqual(["10", "7"]);
    expect(rows.find((r) => r.label === "Weight")).toMatchObject({ group: "specs", values: ["1 lb", "Not stated"] });
    expect(rows.find((r) => r.label === "Color")?.values).toEqual(["Not stated", "Black"]);
    expect(rows.find((r) => r.label === "Retailer rating")?.values).toEqual(["Not stated", "Not stated"]);
  });

  it("leaves out spec fields that repeat a headline row or say nothing comparable", () => {
    const a = product("a", { specs: { Brand: "Acme", Units: "1 Count", "Number Of Items": "1", Weight: "1 lb" } });
    const rows = buildFactRows([a, product("b")], {});
    expect(rows.filter((r) => r.group === "specs").map((r) => r.label)).toEqual(["Weight"]);
  });
});

describe("compareHighlights", () => {
  it("badges the one product that clearly stands out on price, rating and review count", () => {
    const a = product("a", { priceAmountCents: 1500 });
    const b = product("b", { priceAmountCents: 2500 });
    const result = compareHighlights([a, b], { a: rating(4.2, 30), b: rating(4.6, 12) });
    expect(result.a).toEqual(["lowest_price", "most_reviewed"]);
    expect(result.b).toEqual(["top_rated"]);
  });

  it("calls the cheapest price only a listed price, unless every price was checked by hand", () => {
    const listed = compareHighlights([product("a", { priceAmountCents: 1000 }), product("b", { priceAmountCents: 2000 })], {});
    expect(listed.a).toContain("lowest_price");
    const checked = (id: string, cents: number) => product(id, { priceAmountCents: cents, priceText: "Price checked on Amazon by hand (2026-11-20)" });
    expect(compareHighlights([checked("a", 1000), checked("b", 2000)], {}).a).toContain("lowest_checked_price");
    expect(compareHighlights([checked("a", 1000), product("b", { priceAmountCents: 2000 })], {}).a).toContain("lowest_price");
  });

  it("ignores a price older than 30 days: a product showing Price unavailable never wins lowest price", () => {
    const stale = product("a", { priceAmountCents: 500, priceObservedAt: "2023-09-01T00:00:00.000Z" });
    const fresh1 = product("b", { priceAmountCents: 2000 });
    const fresh2 = product("c", { priceAmountCents: 3000 });
    expect(compareHighlights([stale, fresh1], {}).a).not.toContain("lowest_price");
    expect(compareHighlights([stale, fresh1], {}).b).not.toContain("lowest_price");
    expect(compareHighlights([stale, fresh1, fresh2], {}).b).toContain("lowest_price");
  });

  it("gives no badge on a tie, or when the evidence is too thin", () => {
    const a = product("a", { priceAmountCents: 2000 });
    const b = product("b", { priceAmountCents: 2000 });
    expect(compareHighlights([a, b], { a: rating(4.5, 10), b: rating(4.5, 10) })).toEqual({ a: [], b: [] });
    expect(compareHighlights([a, b], { a: rating(5, 2), b: rating(3, 2) })).toEqual({ a: [], b: [] });
  });

  it("ignores products with no verified USD price, and a single product gets nothing", () => {
    const a = product("a", { priceAmountCents: 1000 });
    const b = product("b", { priceAmountCents: null });
    expect(compareHighlights([a, b], { a: rating(null, 5), b: rating(null, 5) }).a).not.toContain("lowest_price");
    expect(compareHighlights([a], { a: rating(4, 5) })).toEqual({ a: [] });
  });
});
