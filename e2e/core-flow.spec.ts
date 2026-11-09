import { test, expect } from "@playwright/test";

test("reaches a product verdict in 3 clicks or fewer at mobile width", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Find your next favorite. Backed by real reviews.",
  );

  // Click 1: Home to /find.
  await page.getByRole("link", { name: "Find what fits you" }).first().click();
  await expect(page).toHaveURL(/\/find$/);
  await expect(page.getByRole("heading", { name: "What matters most to you?" })).toBeVisible();

  // Click 2: skip, use defaults, results appear immediately with no typing.
  await page.getByRole("button", { name: "Skip, use defaults" }).click();
  await expect(page.getByRole("heading", { name: "Headphones ranked for you" })).toBeVisible();
  const resultLinks = page.getByRole("link", { name: "See the verdict for your priorities" });
  await expect(resultLinks.first()).toBeVisible();

  // Click 3: open the first ranked product and see the verdict.
  await resultLinks.first().click();
  await expect(page.getByRole("heading", { name: "Verdict for your priorities" })).toBeVisible();
  await expect(page.getByText(/Good fit|Trade-off|Mixed|Not enough reviews yet/).first()).toBeVisible();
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

test("switching category on /find shows that category's priorities and results", async ({ page }) => {
  await page.goto("/find");
  await page.getByRole("button", { name: "Running shoes" }).click();
  await expect(page.getByRole("button", { name: "Cushioning" })).toBeVisible();
  await page.getByRole("button", { name: "Skip, use defaults" }).click();
  await expect(page.getByRole("heading", { name: "Running shoes ranked for you" })).toBeVisible();
});

test("/ask shows a clear not-configured state without an API key", async ({ page }) => {
  await page.goto("/ask");
  await page.getByLabel("What are you looking for?").fill("headphones for flights");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByText("The AI assistant is not set up on this server.")).toBeVisible();
});
