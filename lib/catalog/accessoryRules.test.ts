import { describe, expect, it } from "vitest";
import { looksLikeAccessory } from "./accessoryRules";

describe("looksLikeAccessory", () => {
  it("flags covers, cables, adapters and standalone chargers", () => {
    for (const name of [
      "R-fun AirPods Case Cover, Soft Silicone Protective Cover with Keychain for Women Men",
      "BRG Compatible with Airpods Pro Case,Soft Silicone Skin Case Cover Shock-Absorbing",
      "Filoto Case for Airpods, Airpod Case Cover for Apple Airpods 2&1 Charging Case",
      "Compatible with AirPods Pro Case Cover Silicone Protective Case Skin for Airpods Pro 2019",
      "Syncwire 3.5mm Aux Cable Auxiliary Audio Cable Male to Male Nylon Braided Headphone Cord",
      "Amazon Basics 3.5mm Aux Jack Audio Extension Cable, Male to Female",
      "Apple Lightning to 3.5 mm Headphone Jack Adapter",
      "Apple MagSafe Charger - Wireless Charger with Fast Charging Capability",
      "Replacement Ear Pads Cushions for Sony Headphones",
    ]) {
      expect(looksLikeAccessory(name), name).toBe(true);
    }
  });

  it("keeps real headphones and earbuds, even when they come with a charging case", () => {
    for (const name of [
      "Apple AirPods (2nd Generation) Wireless Earbuds with Lightning Charging Case Included",
      "Apple AirPods Pro (1st Generation) with MagSafe Charging Case",
      "TOZO T10 Bluetooth 5.3 Wireless Earbuds with Wireless Charging Case IPX8 Waterproof",
      "Skullcandy Dime True Wireless In-Ear Bluetooth Earbuds Compatible with iPhone and Android / Charging Case",
      "iLuv myBuds Wireless Earbuds, Bluetooth 5.3, Includes Charging Case & 4 Ear Tips, TB100 Yellow",
      "Sony WH-1000XM5 Wireless Noise Canceling Over-Ear Headphones",
    ]) {
      expect(looksLikeAccessory(name), name).toBe(false);
    }
  });
});

describe("looksLikeAddOn", () => {
  it("flags add-ons in any category and keeps devices that merely include one", async () => {
    const { looksLikeAddOn } = await import("./accessoryRules");
    expect(looksLikeAddOn("Controller Charging Dock Station for Xbox")).toBe(true);
    expect(looksLikeAddOn("Laptop Backpack, Water Resistant")).toBe(true);
    expect(looksLikeAddOn("Wireless Earbuds with Charging Case, 40H Playtime")).toBe(false);
    expect(looksLikeAddOn("Wireless Game Controller Pro")).toBe(false);
    expect(looksLikeAddOn("Bluetooth Speaker, Portable, Waterproof")).toBe(false);
  });
});
