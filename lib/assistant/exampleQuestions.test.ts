import { describe, expect, it } from "vitest";
import { EXAMPLE_CANDIDATES, pickExamples, type ExampleProduct } from "./exampleQuestions";

const withMentions = (name: string, attribute: string, n: number): ExampleProduct => ({ name, evidence: { [attribute]: { positive: { n, w: n } } } });
const many = (name: string, attribute: string, count: number, n = 6) => Array.from({ length: count }, (_, i) => withMentions(`${name} ${i}`, attribute, n));

describe("pickExamples", () => {
  it("keeps an example only when enough matching products have enough mentions", () => {
    const picked = pickExamples({
      headphones: many("Studio Headphones", "comfort", 8),
      electronics: [...many("Slim Mouse", "battery", 3), ...many("Mouse Pad", "battery", 20)],
    });
    expect(picked).toEqual(["A comfortable pair of headphones for long flights"]);
  });

  it("ignores accessories and products with too few mentions", () => {
    expect(pickExamples({ headphones: many("AirPods Case Cover", "comfort", 20) })).toEqual([]);
    expect(pickExamples({ headphones: many("Studio Headphones", "comfort", 20, 4) })).toEqual([]);
  });

  it("returns at most the requested number, in candidate order", () => {
    const all = {
      headphones: many("Studio Headphones", "comfort", 8),
      electronics: many("Wireless Mouse", "battery", 8),
      gaming_toys_hobbies: many("Wireless Controller", "durability", 8),
      clothing_accessories: many("Cotton Shirt", "comfort", 8),
    };
    const picked = pickExamples(all, 3);
    expect(picked).toHaveLength(3);
    expect(picked).toEqual(EXAMPLE_CANDIDATES.slice(0, 3).map((c) => c.text));
  });
});
