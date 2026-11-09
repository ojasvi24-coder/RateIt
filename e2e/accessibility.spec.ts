import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const PAGES = [
  "/",
  "/find",
  "/products/nimbus-anc?p=comfort,noise_cancelling,battery",
  "/products/cloudrest-endurance?p=cushioning,durability,price",
  "/compare",
  "/compare?category=running_shoes",
  "/find?category=electronics",
  "/products/pulsebook-air-14",
  "/how-it-works",
  "/trust",
  "/about",
  "/feedback",
  "/ask",
];

for (const path of PAGES) {
  test(`no serious or critical axe violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    const seriousOrWorse = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    if (seriousOrWorse.length > 0) {
      console.log(JSON.stringify(seriousOrWorse, null, 2));
    }
    expect(seriousOrWorse).toEqual([]);
  });
}
