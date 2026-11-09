import { test, expect } from "@playwright/test";

test("admin is gated: unauthenticated visit redirects to login", async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login/);
  await expect(page.getByRole("heading", { name: "Admin access" })).toBeVisible();
});

test("health check reports ok and configuration state", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.ok()).toBe(true);
  const body = await res.json();
  expect(body.checks.database).toBe("ok");
  expect(["ok", "error"]).toContain(body.checks.ai_assistant);
});

test("saving a product from /find shows it on /saved, unsaving removes it", async ({ page }) => {
  await page.goto("/find");
  await page.getByRole("button", { name: "Skip, use defaults" }).click();
  await expect(page.getByRole("heading", { name: "Headphones ranked for you" })).toBeVisible();
  await expect(page.getByRole("link", { name: "See the verdict for your priorities" }).first()).toBeVisible();

  const saveButtons = page.getByRole("button", { name: "Save for later" });
  await expect(saveButtons.first()).toBeVisible();
  await saveButtons.first().click();

  await page.goto("/saved");
  await expect(page.getByRole("heading", { name: "Saved" })).toBeVisible();
  const savedLinks = page.locator("main a[href^='/products/']");
  await expect(savedLinks.first()).toBeVisible();

  await page.getByRole("button", { name: "Remove from saved" }).first().click();
  await expect(page.getByText("Nothing saved yet")).toBeVisible();
});
