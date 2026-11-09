import { test } from "@playwright/test";

const PAGES = [
  { path: "/", name: "home" },
  { path: "/find", name: "find" },
  { path: "/find?category=gaming_toys_hobbies", name: "find-gaming" },
  { path: "/products/nimbus-anc?p=comfort,noise_cancelling,battery", name: "product" },
  { path: "/compare?ids=nimbus-anc,hushline-x2&category=headphones", name: "compare" },
  { path: "/ask", name: "ask" },
];

for (const { path, name } of PAGES) {
  test(`screenshot ${name}`, async ({ page }, testInfo) => {
    const width = testInfo.project.use.viewport?.width ?? 375;
    await page.goto(path);
    await page.screenshot({
      path: `qa-screenshots/${name}-${width}.png`,
      fullPage: true,
    });
  });
}
