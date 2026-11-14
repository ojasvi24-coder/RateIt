import { afterEach, describe, expect, it } from "vitest";
import { applyFilters, baselineScore, labelFor, mentionCount, scenarioFeatures, categoryContext, type RankableProduct } from "./evidence";
import { activeRanker, explain, rankProducts, rankerEval, trainedWeights } from "./trained";

// Hand-written fixtures: no database, no snapshot.

const product = (slug: string, overrides: Partial<RankableProduct> = {}): RankableProduct => ({
  slug,
  category: "electronics",
  subcategory: null,
  priceCents: 5000,
  qualifyingReviewCount: 20,
  ratingAverage: 4,
  evidence: {},
  ...overrides,
});
const ev = (pos: number, neg = 0, mixed = 0) => ({
  ...(pos ? { positive: { n: pos, w: pos } } : {}),
  ...(neg ? { negative: { n: neg, w: neg } } : {}),
  ...(mixed ? { mixed: { n: mixed, w: mixed } } : {}),
});
const LABELS = { battery: "Battery", display: "Display", price: "Price" };

describe("labelFor and baselineScore (the existing rule, from aggregates)", () => {
  it("needs three mentions before it says anything", () => {
    expect(labelFor(ev(2))).toBe("not_enough_reviews");
    expect(labelFor(ev(3))).toBe("good_fit");
    expect(labelFor(ev(0, 3))).toBe("trade_off");
    expect(labelFor(ev(3, 1))).toBe("mixed");
    expect(mentionCount(ev(2, 1, 1))).toBe(4);
  });

  it("adds positive weight for a good fit, subtracts negative for a trade-off, halves for mixed", () => {
    const p = product("a", { evidence: { battery: ev(8), display: ev(0, 4), price: ev(4, 2) } });
    expect(baselineScore(p, { attributes: ["battery"] })).toBe(8);
    expect(baselineScore(p, { attributes: ["display"] })).toBe(-4);
    expect(baselineScore(p, { attributes: ["price"] })).toBe(4 * 0.5 - 2 * 0.5);
    expect(baselineScore(p, { attributes: ["battery", "battery"] })).toBe(8);
  });
});

describe("shopper filters are applied before ranking", () => {
  const catalog = [
    product("cheap", { priceCents: 2000, evidence: { battery: ev(2) } }),
    product("mid", { priceCents: 6000, evidence: { battery: ev(15) } }),
    product("pricey", { priceCents: 20000, evidence: { battery: ev(30) } }),
    product("unknown-price", { priceCents: null, evidence: { battery: ev(25) } }),
    product("other-category", { category: "headphones", priceCents: 1000, evidence: { battery: ev(40) } }),
  ];

  it("removes over-budget, unknown-price and other-category products", () => {
    const kept = applyFilters(catalog, { category: "electronics", budgetCents: 7000 }).map((p) => p.slug);
    expect(kept).toEqual(["cheap", "mid"]);
  });

  it.each(["trained", "baseline"] as const)("the %s ranker never returns a filtered-out product", (ranker) => {
    const ranked = rankProducts(catalog, {
      filters: { category: "electronics", budgetCents: 7000 },
      scenario: { attributes: ["battery"] },
      labels: LABELS,
      ranker,
    });
    expect(ranked.map((r) => r.slug).sort()).toEqual(["cheap", "mid"]);
  });

  it("applies a subcategory filter", () => {
    const withSub = [product("x", { subcategory: "USB Cables" }), product("y", { subcategory: "Speakers" }), product("z")];
    expect(applyFilters(withSub, { category: "electronics", subcategoryValues: ["USB Cables"] }).map((p) => p.slug)).toEqual(["x"]);
  });
});

describe("the trained ranker responds to the shopper's priorities", () => {
  const strongBattery = product("battery-phone", { evidence: { battery: ev(14, 1), display: ev(1, 4) } });
  const strongDisplay = product("display-monitor", { evidence: { battery: ev(1, 4), display: ev(14, 1) } });
  const request = (attributes: string[]) => ({
    filters: { category: "electronics" },
    scenario: { attributes },
    labels: LABELS,
    ranker: "trained" as const,
  });

  it("puts the product with the stronger evidence on the top priority first, and flips with the priority", () => {
    expect(rankProducts([strongBattery, strongDisplay], request(["battery"]))[0].slug).toBe("battery-phone");
    expect(rankProducts([strongBattery, strongDisplay], request(["display"]))[0].slug).toBe("display-monitor");
  });

  it("weights an earlier priority more than a later one", () => {
    expect(rankProducts([strongBattery, strongDisplay], request(["battery", "display"]))[0].slug).toBe("battery-phone");
    expect(rankProducts([strongBattery, strongDisplay], request(["display", "battery"]))[0].slug).toBe("display-monitor");
  });

  it("ranks identical products only by the evidence", () => {
    const better = product("better", { evidence: { battery: ev(12, 0) } });
    const worse = product("worse", { evidence: { battery: ev(3, 9) } });
    expect(rankProducts([worse, better], request(["battery"]))[0].slug).toBe("better");
  });

  it("has finite weights for every feature", () => {
    for (const value of Object.values(trainedWeights())) expect(Number.isFinite(value)).toBe(true);
  });

  it("gives the same features for the same input", () => {
    const ctx = categoryContext([strongBattery, strongDisplay]);
    expect(scenarioFeatures(strongBattery, { attributes: ["battery"] }, ctx)).toEqual(scenarioFeatures(strongBattery, { attributes: ["battery"] }, ctx));
  });
});

describe("explanations come only from the product's own evidence", () => {
  const rq = (attributes: string[]) => ({ filters: { category: "electronics" }, scenario: { attributes }, labels: LABELS });

  it("names strengths and the main trade-off with real counts", () => {
    const p = product("p", { qualifyingReviewCount: 25, evidence: { battery: ev(9, 1), display: ev(0, 6) } });
    const lines = explain(p, rq(["battery", "display"]), "trained");
    expect(lines.find((l) => l.kind === "strength")?.text).toBe("9 of 25 detailed reviews praise battery; 1 criticize it.");
    expect(lines.find((l) => l.kind === "tradeoff")?.text).toBe("6 of 25 detailed reviews criticize display.");
  });

  it("does not invent praise when the product has none", () => {
    const lines = explain(product("p", { evidence: {} }), rq(["battery"]), "baseline");
    expect(lines).toHaveLength(1);
    expect(lines[0].kind).toBe("tradeoff");
    expect(lines[0].text).toMatch(/No detailed review mentions battery/);
  });
});

describe("which ranker is active", () => {
  const original = process.env.RANKER;
  afterEach(() => {
    if (original === undefined) delete process.env.RANKER;
    else process.env.RANKER = original;
  });

  it("follows the recorded held-out evaluation", () => {
    delete process.env.RANKER;
    expect(activeRanker()).toBe(rankerEval.active ? "trained" : "baseline");
  });

  it("falls back to the baseline when forced", () => {
    process.env.RANKER = "baseline";
    expect(activeRanker()).toBe("baseline");
  });
});
