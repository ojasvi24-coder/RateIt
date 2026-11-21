import { describe, expect, it } from "vitest";
import { buildCheckPrompt } from "./checkPrompt";

describe("buildCheckPrompt", () => {
  const prompt = buildCheckPrompt([
    { n: 1, name: `TOZO A1 "Mini" Earbuds ${String.fromCharCode(0x2013)} Bluetooth`, link: "https://www.amazon.com/dp/B09PRC3WC5" },
    { n: 7, name: "Reynolds Kitchens Slow Cooker Liners", link: "https://www.amazon.com/dp/B09NGXCSD1" },
  ]);

  it("lists every row with its sheet number, a clean name and its link", () => {
    expect(prompt).toContain("Rows (n, name, amazon_link):");
    expect(prompt).toContain("1,\"TOZO A1 'Mini' Earbuds - Bluetooth\",https://www.amazon.com/dp/B09PRC3WC5");
    expect(prompt).toContain('7,"Reynolds Kitchens Slow Cooker Liners",https://www.amazon.com/dp/B09NGXCSD1');
  });

  it("asks for the exact output the apply script reads", () => {
    expect(prompt).toContain("n,price,note");
    for (const note of ["ok", "unavailable", "no_price_shown", "not_found", "title_mismatch", "not_usd", "captcha", "other"]) {
      expect(prompt).toContain(note);
    }
  });

  it("keeps the read-only safety rules and the pacing", () => {
    expect(prompt).toMatch(/read-only/);
    expect(prompt).toMatch(/Do NOT click Add to Cart/);
    expect(prompt).toMatch(/CAPTCHA/);
    expect(prompt).toMatch(/after every 10 rows/);
  });

  it("contains no em dashes", () => {
    expect(prompt).not.toContain(String.fromCharCode(0x2014));
  });
});
