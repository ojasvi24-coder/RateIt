import { describe, expect, it } from "vitest";
import { suggestedPriorities, weakPriorities, type CoverageRow } from "./compareCoverage";

const row = (key: string, attribute: string, perProduct: Record<string, number>): CoverageRow => ({ key, label: key.toUpperCase(), attribute, perProduct });

const coverage: CoverageRow[] = [
  row("comfort", "comfort", { a: 20, b: 12 }),
  row("travel", "comfort", { a: 20, b: 12 }),
  row("battery", "battery", { a: 9, b: 1 }),
  row("sound", "sound", { a: 4, b: 3 }),
  row("price", "price", { a: 0, b: 0 }),
];

describe("weakPriorities", () => {
  it("names the products whose reviews are too thin for a picked priority", () => {
    expect(weakPriorities(coverage, ["comfort", "battery", "price"], ["a", "b"])).toEqual([
      { key: "battery", label: "BATTERY", weakProductIds: ["b"] },
      { key: "price", label: "PRICE", weakProductIds: ["a", "b"] },
    ]);
  });

  it("returns nothing when every product has enough, or the priority is unknown", () => {
    expect(weakPriorities(coverage, ["comfort", "sound"], ["a", "b"])).toEqual([]);
    expect(weakPriorities(coverage, ["nope"], ["a", "b"])).toEqual([]);
  });
});

describe("suggestedPriorities", () => {
  it("offers priorities every product has enough reviews for, best covered first, one per topic", () => {
    const picks = suggestedPriorities(coverage, ["a", "b"]);
    expect(picks.map((p) => p.key)).toEqual(["comfort", "sound"]);
  });

  it("is limited, and empty when no priority has enough reviews on every product", () => {
    expect(suggestedPriorities(coverage, ["a", "b"], 1)).toHaveLength(1);
    expect(suggestedPriorities([row("price", "price", { a: 0, b: 5 })], ["a", "b"])).toEqual([]);
  });
});

describe("strongTopics", () => {
  const defs = [
    { label: "Comfort", attribute: "comfort" },
    { label: "Travel", attribute: "comfort" },
    { label: "Battery", attribute: "battery" },
    { label: "Sound", attribute: "sound" },
  ];

  it("names the best covered topics, one per attribute, only with enough reviews", async () => {
    const { strongTopics } = await import("./compareCoverage");
    expect(strongTopics({ comfort: 12, battery: 7, sound: 5 }, defs)).toEqual(["Comfort", "Battery"]);
    expect(strongTopics({ comfort: 12, battery: 7, sound: 9 }, defs, 3)).toEqual(["Comfort", "Sound", "Battery"]);
    expect(strongTopics({ comfort: 4, battery: 2 }, defs)).toEqual([]);
  });
});
