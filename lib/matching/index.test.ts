import { describe, expect, it } from "vitest";
import { computeInsight, productsForCategory, rankProducts, reviewsForProduct } from "./index";
import type { CategoryId } from "@/lib/types";

// These are integration tests: they run against the real seeded SQLite database
// (prisma/dev.db), not mocked data. Run `npx prisma db seed` before `npm test` if the
// database is empty or was just reset.
//
// All of this project's real fixture products (headphones, running_shoes) are marked
// dataOrigin: "fictional_seed" and are hidden from every customer-facing read path by
// default (see lib/matching/eligibility.ts). This suite intentionally exercises the
// matching engine directly against that fixture data, so every call below opts back in
// via includeFictionalSeed/requireEligible: false, not customer-facing eligibility.

const ALL_HEADPHONE_PRIORITIES = ["comfort", "noise_cancelling", "battery", "sound", "price", "durability"];
const ALL_RUNNING_SHOE_PRIORITIES = [
  "cushioning",
  "fit",
  "breathability",
  "traction",
  "durability",
  "price",
];

async function traceabilityCheck(productIds: string[], priorities: string[]) {
  for (const productId of productIds) {
    const insight = await computeInsight({ productId, priorities, requireEligible: false });
    const reviews = await reviewsForProduct(productId, { requireEligible: false });
    const reviewIds = new Set(reviews.map((r) => r.id));

    for (const fit of [...insight.goodFit, ...insight.tradeOffs]) {
      expect(fit.supportingReviewIds.length).toBeGreaterThan(0);
      for (const id of fit.supportingReviewIds) {
        expect(reviewIds.has(id)).toBe(true);
      }
    }

    const coveredAttributes = new Set([
      ...insight.goodFit.map((f) => f.attribute),
      ...insight.tradeOffs.map((f) => f.attribute),
      ...insight.notStated.map((n) => n.attribute),
    ]);
    expect(coveredAttributes.size).toBeGreaterThan(0);
  }
}

describe("computeInsight traceability", () => {
  it("backs every headphones good fit and trade-off line with real review ids, or marks it not stated", async () => {
    const products = await productsForCategory("headphones", { includeFictionalSeed: true });
    await traceabilityCheck(
      products.map((p) => p.id),
      ALL_HEADPHONE_PRIORITIES,
    );
  });

  it("backs every running shoes good fit and trade-off line with real review ids, or marks it not stated", async () => {
    const products = await productsForCategory("running_shoes", { includeFictionalSeed: true });
    await traceabilityCheck(
      products.map((p) => p.id),
      ALL_RUNNING_SHOE_PRIORITIES,
    );
  });

  it("never fabricates a fit for a priority with zero reviews on that attribute", async () => {
    const insight = await computeInsight({
      productId: "fieldtone-pro",
      priorities: ["durability"],
      requireEligible: false,
    });
    expect(insight.goodFit.length).toBe(0);
    expect(insight.tradeOffs.length).toBe(0);
    expect(insight.notStated[0]?.attribute).toBe("durability");
  });

  it("throws rather than silently matching a priority key from the wrong category", async () => {
    await expect(
      computeInsight({ productId: "stridefoam-horizon", priorities: ["comfort"], requireEligible: false }),
    ).rejects.toThrow();
  });
});

describe("conflicts", () => {
  it("surfaces a comfort conflict for nimbus-anc with differing reviewer contexts", async () => {
    const insight = await computeInsight({
      productId: "nimbus-anc",
      priorities: ["comfort", "noise_cancelling", "battery"],
      requireEligible: false,
    });
    const comfortConflict = insight.conflicts.find((c) => c.attribute === "comfort");
    expect(comfortConflict).toBeDefined();
    expect(comfortConflict!.positiveReviewIds.length).toBeGreaterThan(0);
    expect(comfortConflict!.negativeReviewIds.length).toBeGreaterThan(0);
  });

  it("does not report a conflict when an attribute has no opposing evidence", async () => {
    const insight = await computeInsight({ productId: "nimbus-anc", priorities: ["battery"], requireEligible: false });
    const batteryConflict = insight.conflicts.find((c) => c.attribute === "battery");
    expect(batteryConflict).toBeUndefined();
  });

  it("surfaces a fit conflict for pacecore-tempo between narrow and wide feet", async () => {
    const insight = await computeInsight({ productId: "pacecore-tempo", priorities: ["fit"], requireEligible: false });
    const fitConflict = insight.conflicts.find((c) => c.attribute === "fit");
    expect(fitConflict).toBeDefined();
    expect(fitConflict!.positiveReviewIds.length).toBeGreaterThan(0);
    expect(fitConflict!.negativeReviewIds.length).toBeGreaterThan(0);
  });
});

describe("Maya's path: travel, comfort, noise cancelling, battery", () => {
  it("ranks nimbus-anc highly and surfaces its comfort trade-off", async () => {
    const products = await productsForCategory("headphones", { includeFictionalSeed: true });
    const ranked = await rankProducts(
      products.map((p) => p.id),
      ["travel", "comfort", "noise_cancelling", "battery"],
      undefined,
      { requireEligible: false },
    );
    const nimbus = ranked.find((r) => r.productId === "nimbus-anc")!;
    expect(nimbus).toBeDefined();
    expect(nimbus.insight.goodFit.some((f) => f.attribute === "noise_cancelling")).toBe(true);
    expect(nimbus.insight.conflicts.some((c) => c.attribute === "comfort")).toBe(true);
    const driftwood = ranked.find((r) => r.productId === "driftwood-lite")!;
    expect(nimbus.insight.score).toBeGreaterThan(driftwood.insight.score);
  });
});

describe("running shoes: a marathoner's path", () => {
  it("ranks cloudrest-endurance above zephyr-mile for long distance cushioning", async () => {
    const products = await productsForCategory("running_shoes", { includeFictionalSeed: true });
    const ranked = await rankProducts(
      products.map((p) => p.id),
      ["long_distance", "cushioning", "durability"],
      undefined,
      { requireEligible: false },
    );
    const cloudrest = ranked.find((r) => r.productId === "cloudrest-endurance")!;
    const zephyr = ranked.find((r) => r.productId === "zephyr-mile")!;
    expect(cloudrest.insight.score).toBeGreaterThan(zephyr.insight.score);
  });
});

describe("custom priority keyword matching", () => {
  it("labels custom priority matches as keyword matches", async () => {
    const insight = await computeInsight({
      productId: "fieldtone-pro",
      priorities: ["sound"],
      customKeyword: "footsteps",
      requireEligible: false,
    });
    const keywordMatches = insight.matchReasons.filter((m) => m.isKeywordMatch);
    expect(keywordMatches.length).toBeGreaterThan(0);
    expect(keywordMatches[0].reason).toContain("footsteps");
  });
});

describe("category scoping", () => {
  it("productsForCategory only returns products in that category", async () => {
    const categories: CategoryId[] = ["headphones", "running_shoes"];
    for (const category of categories) {
      const list = await productsForCategory(category, { includeFictionalSeed: true });
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((p) => p.category === category)).toBe(true);
    }
  });
});

// Real integration test against real imported data (gaming_toys_hobbies, from the Amazon
// Reviews 2023 Video_Games import), not fictional_seed fixtures: data/categories/
// gaming-toys-hobbies.json's subcategories config did not exist before that import, so
// there is no fixture equivalent to test the same filter against deterministically.
// Depends on that real data existing (see DECISIONS.md's Stage 4/7 writeups); skipped
// gracefully, not failed, if a fresh environment has not run that import yet.
describe("subcategory filtering (real gaming_toys_hobbies data)", () => {
  it("only returns products whose raw subcategory matches the selected bucket's keywords", async () => {
    const all = await productsForCategory("gaming_toys_hobbies");
    if (all.length === 0) return; // no real import run yet in this environment

    const headsets = await productsForCategory("gaming_toys_hobbies", { subcategoryKey: "headsets" });
    expect(headsets.length).toBeGreaterThan(0);
    expect(headsets.length).toBeLessThan(all.length);
  });

  it("returns an empty list for an unknown subcategory key, not the unfiltered list", async () => {
    const all = await productsForCategory("gaming_toys_hobbies");
    if (all.length === 0) return;

    const result = await productsForCategory("gaming_toys_hobbies", { subcategoryKey: "not-a-real-key" });
    expect(result).toHaveLength(0);
  });
});
