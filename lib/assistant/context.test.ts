import { describe, expect, it } from "vitest";
import { buildGroundingContext } from "./context";
import { getAllCategoryConfigs } from "@/lib/matching/categories";

describe("buildGroundingContext", () => {
  it("includes every known category, not just the original two", async () => {
    const context = await buildGroundingContext();
    for (const config of getAllCategoryConfigs()) {
      expect(context).toContain(config.category);
    }
  });
});
