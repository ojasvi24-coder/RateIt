import { describe, expect, it } from "vitest";
import { pickProductsByEvidence, productTypeWords, topicsForQuery, type RetrievalProduct } from "./retrieval";

const product = (slug: string, name: string, attribute: string, n: number, category = "gaming_toys_hobbies"): RetrievalProduct => ({
  slug,
  name,
  category,
  qualifyingReviewCount: 20,
  evidence: { [attribute]: { positive: { n, w: n } } },
});

describe("question analysis", () => {
  it("separates product-type words from topic and filler words", () => {
    expect(productTypeWords("A game controller that holds up to heavy use")).toEqual(["game", "controller"]);
    expect(productTypeWords("A comfortable pair of headphones for long flights")).toEqual(["headphones"]);
  });

  it("matches a product type against what the listing says it is, not what it is for", () => {
    const listings = [
      product("m1", "Wireless Mouse, 2.4G Ergonomic Optical Mouse for Laptop", "battery", 9, "electronics"),
      product("m2", "Cable for Laptop Charging", "battery", 9, "electronics"),
      product("m3", "Mouse Pad for Laptop", "battery", 9, "electronics"),
    ];
    expect(pickProductsByEvidence("a laptop with battery life for a school day", listings)).toEqual([]);
  });

  it("maps topic words to review topics", () => {
    expect(topicsForQuery("A game controller that holds up to heavy use")).toContain("durability");
    expect(topicsForQuery("a laptop with battery life for a school day")).toContain("battery");
    expect(topicsForQuery("comfortable headphones for long flights")).toContain("comfort");
  });
});

describe("pickProductsByEvidence", () => {
  const catalog = [
    product("c1", "Wireless Game Controller Pro", "durability", 9),
    product("c2", "Controller for Switch", "durability", 6),
    product("c3", "Retro Game Controller", "durability", 4),
    product("c4", "Controller Charging Dock Station", "durability", 20),
    product("c5", "Budget Controller", "durability", 1),
    product("x1", "Gaming Mouse", "durability", 30),
  ];

  it("keeps matching products with review evidence on the topic, best first, without accessories", () => {
    const picks = pickProductsByEvidence("A game controller that holds up to heavy use", catalog);
    expect(picks.map((p) => p.slug)).toEqual(["c1", "c3", "c2"]);
  });

  it("returns nothing when the question names no product type or too few products match", () => {
    expect(pickProductsByEvidence("something good for heavy use", catalog)).toEqual([]);
    expect(pickProductsByEvidence("a drone that holds up to heavy use", catalog)).toEqual([]);
  });

  it("includes an accessory only when the question asks for one", () => {
    const picks = pickProductsByEvidence("a controller charging dock that lasts", catalog.concat(product("c6", "Controller Dock Pro", "battery", 9), product("c7", "Controller Dock Slim", "battery", 8), product("c8", "Controller Dock Mini", "battery", 7)));
    expect(picks.length).toBeGreaterThanOrEqual(3);
  });
});
