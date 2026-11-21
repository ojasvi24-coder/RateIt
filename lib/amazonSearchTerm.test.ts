import { describe, expect, it } from "vitest";
import { amazonSearchTerm } from "./productDisplayName";

describe("amazonSearchTerm", () => {
  it("does not repeat the brand when the short name already starts with it", () => {
    expect(amazonSearchTerm("Aftershokz", "Aftershokz Aeropex Mini (Rebranded as Shokz OpenRun Mini) Bone Conduction Wireless Bluetooth Headphones")).toBe("Aftershokz Aeropex Mini");
  });
  it("puts the brand in front when the name does not mention it", () => {
    expect(amazonSearchTerm("Anker", "2.4G Wireless Vertical Ergonomic Optical Mouse, 800 / 1200 / 1600 DPI")).toMatch(/^Anker /);
  });
  it("falls back to the short name when there is no brand", () => {
    expect(amazonSearchTerm("", "Apple AirPods Pro (1st Generation) with MagSafe Charging Case")).toBe("Apple AirPods Pro");
  });
});
