import { describe, expect, it } from "vitest";
import { looksLikeNonProduct } from "./nonProductRules";

describe("looksLikeNonProduct", () => {
  it("flags digital gift cards and codes", () => {
    for (const name of [
      "$25 PlayStation Store Gift Card [Digital Code]",
      "$40 Xbox Gift Card [Digital Code]",
      "$45 Nintendo eShop Gift Card [Digital Code]",
      "Amazon.com Gift Card in a Greeting Card",
    ]) {
      expect(looksLikeNonProduct(name), name).toBe(true);
    }
  });

  it("flags editions sold for another country", () => {
    expect(looksLikeNonProduct("Animal Crossing New Horizons Switch - (UK VERSION)")).toBe(true);
    expect(looksLikeNonProduct("Animal Crossing: New Horizons (German Version)")).toBe(true);
    expect(looksLikeNonProduct("Pokemon Sword Japanese Edition for Switch")).toBe(true);
  });

  it("keeps real products, including ones that merely mention a card or a country", () => {
    for (const name of [
      "Nintendo Switch Pro Controller",
      "Leather Wallet with Gift Card Slot and RFID Blocking",
      "64GB SD Card Class 10 SDXC Flash Memory Card",
      "Sony WH-1000XM5 Wireless Noise Canceling Headphones",
      "Made in Germany Stainless Steel Chef Knife, 8 Inch",
    ]) {
      expect(looksLikeNonProduct(name), name).toBe(false);
    }
  });
});
