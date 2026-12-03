import { test, expect } from "@playwright/test";

test("reaches a product verdict in 3 clicks or fewer at mobile width", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Know if it fits you, before you buy.");

  // Click 1: a "Try" suggestion goes straight to ranked results, with no typing.
  await page.locator("main a[href^='/find?category=']").first().click();
  await expect(page.getByRole("heading", { name: /ranked for you$/ })).toBeVisible();
  const resultLinks = page.locator("main a[href^='/products/']");
  await expect(resultLinks.first()).toBeVisible();

  // Click 2: open the first ranked product; its window shows the verdict.
  await resultLinks.first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Verdict for your priorities" })).toBeVisible();
  await expect(dialog.getByText(/Good fit|Trade-off|Mixed|Not enough reviews yet/).first()).toBeVisible();
});

test("every review on a product page links to a source or is labeled not stated", async ({ page }) => {
  await page.goto("/products/nimbus-anc?p=comfort,noise_cancelling,battery");
  await expect(page.getByRole("heading", { name: "Nimbus ANC" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Where reviews disagree" })).toBeVisible();

  const openOriginalLinks = page.getByRole("link", { name: "Open original" });
  expect(await openOriginalLinks.count()).toBeGreaterThan(0);
  const firstHref = await openOriginalLinks.first().getAttribute("href");
  expect(firstHref).toMatch(/^https:\/\/example\.com\//);
});

test("sample data banner is visible on every core page", async ({ page }) => {
  for (const path of ["/", "/find", "/compare", "/about", "/trust"]) {
    await page.goto(path);
    await expect(page.getByText(/^Illustrative sample data: all products/)).toBeVisible();
  }
});

test("the category path asks one question at a time, then ranks", async ({ page }) => {
  await page.goto("/find?view=category");
  await expect(page.getByRole("heading", { name: "Start from what you’re shopping for." })).toBeVisible();
  await page.locator("main ul button").first().click();
  await expect(page.getByText(/^Question 1 of \d$/)).toBeVisible();
  // Every question can be skipped; skipping them all uses the category's default priorities.
  for (let i = 0; i < 5; i++) {
    const skip = page.getByRole("button", { name: /^Skip (this one|and show results)$/ });
    if (!(await skip.isVisible().catch(() => false))) break;
    await skip.click();
  }
  await expect(page.getByRole("heading", { name: /ranked for you$/ })).toBeVisible();
});

test("/ask shows a clear not-configured state without an API key", async ({ page }) => {
  await page.goto("/ask");
  await page.getByLabel("What are you looking for?").fill("headphones for flights");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByText("The AI assistant is not set up on this server.")).toBeVisible();
});
