import { describe, expect, it } from "vitest";
import { matchQuery } from "./queryMatch";

describe("matchQuery", () => {
  it("finds the category and priority from a plain request", () => {
    const m = matchQuery("Best headphones for comfort");
    expect(m.category).toBe("headphones");
    expect(m.priorities).toContain("comfort");
  });

  it("uses product-type words when the category name is not said", () => {
    expect(matchQuery("earbuds with good battery").category).toBe("headphones");
  });

  it("returns no category instead of guessing", () => {
    const m = matchQuery("something nice for my mom");
    expect(m.category).toBeNull();
    expect(m.priorities).toEqual([]);
  });

  it("skips categories the site cannot show right now", () => {
    expect(matchQuery("Best headphones for comfort", ["electronics"]).category).toBeNull();
  });

  it("matches whole words only", () => {
    // "fitness" must not be read as the word "fit".
    const m = matchQuery("headphones for fitness");
    expect(m.category).toBe("headphones");
  });

  it("returns at most three priorities", () => {
    const m = matchQuery("headphones comfort battery sound price durability travel noise cancelling");
    expect(m.priorities.length).toBeLessThanOrEqual(3);
  });
});
