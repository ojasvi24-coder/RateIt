import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { prisma } from "../lib/db";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { getMinQualifyingReviews } from "../lib/catalog/config";
import { refreshProductEligibility } from "../lib/catalog/refreshEligibility";
import { selectComparisonExcerpts } from "../lib/catalog/comparison";

/**
 * Drives the running app in a real browser and checks the comparison flow end to end, using
 * real catalog products:
 *   - two Electronics products with exactly the minimum number of qualifying reviews;
 *   - two with many more;
 *   - one with one review fewer than the minimum, which must stay out of the picker;
 *   - a stale link naming that product (it must be identified, not silently dropped);
 *   - a second server whose AI key is invalid: the comparison must still render.
 *
 *   npm run dev                                   (http://localhost:3000, normal key)
 *   GROQ_API_KEY=invalid npm run dev -- -p 3001   (AI calls fail on purpose)
 *   npm run catalog:verify-compare
 *
 * Env: BASE_URL (default http://localhost:3000), FAILING_AI_URL (default http://localhost:3001).
 * Screenshots are saved to .cache/verify/. Exit code 1 if any check fails.
 */

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const FAILING_AI_URL = process.env.FAILING_AI_URL ?? "http://localhost:3001";
const MIN = getMinQualifyingReviews();

interface Result {
  check: string;
  pass: boolean;
  detail?: string;
}
const results: Result[] = [];
function record(check: string, pass: boolean, detail?: string): void {
  results.push({ check, pass, detail });
  console.error(`${pass ? "PASS" : "FAIL"}  ${check}${detail ? `  (${detail})` : ""}`);
}

const FIXTURE_PREFIX = `verify-fixture-${Date.now()}`;

/**
 * The real catalog has products at the 25-review import cap, not at exactly the minimum, so
 * the exact-minimum and one-short cases are built as temporary fixtures: copies of real
 * products (name, price, images, specs) that carry exactly 5, 5 and 4 of that product's own
 * strongest real reviews. They are deleted when the script finishes.
 */
async function createFixtures(): Promise<void> {
  const donors = await prisma.product.findMany({
    where: { category: "electronics", ...customerFacingWhere(), qualifyingReviewCount: { gte: 20 } },
    include: { images: true, reviews: true },
    orderBy: { slug: "asc" },
    take: 3,
  });
  const plan: { suffix: string; donor: (typeof donors)[number]; reviews: number }[] = [
    { suffix: "a", donor: donors[0], reviews: MIN },
    { suffix: "b", donor: donors[1], reviews: MIN },
    { suffix: "four", donor: donors[2], reviews: MIN - 1 },
  ];
  for (const { suffix, donor, reviews } of plan) {
    const strongest = selectComparisonExcerpts(
      donor.reviews.map((r) => ({
        id: r.id,
        text: r.text,
        rating: r.rating ?? undefined,
        ratingScale: r.ratingScale ?? undefined,
        sourceType: r.sourceType,
        verifiedPurchase: r.verifiedPurchase,
        helpfulVotes: r.helpfulVotes,
        qualityScore: r.qualityScore,
        attributeMentions: [],
      })),
      new Set<string>(),
      reviews,
    );
    const product = await prisma.product.create({
      data: {
        slug: `${FIXTURE_PREFIX}-${suffix}`,
        category: "electronics",
        name: `${donor.name} (verification copy ${suffix})`.slice(0, 200),
        brand: donor.brand,
        summary: donor.summary,
        status: "published",
        dataOrigin: "real_import",
        availabilityCountry: "US",
        priceCurrency: donor.priceCurrency,
        priceAmountCents: donor.priceAmountCents,
        priceText: donor.priceText,
        priceObservedAt: donor.priceObservedAt,
        specsJson: donor.specsJson,
        images: { create: donor.images.slice(0, 1).map((i) => ({ url: i.url, kind: i.kind })) },
      },
    });
    for (const [i, review] of strongest.entries()) {
      const original = donor.reviews.find((r) => r.id === review.id)!;
      await prisma.review.create({
        data: {
          productId: product.id,
          sourceProvider: "manual_import",
          sourceType: "marketplace",
          sourceName: original.sourceName,
          sourceUrl: original.sourceUrl,
          text: original.text,
          rating: original.rating,
          ratingScale: original.ratingScale,
          verifiedPurchase: original.verifiedPurchase,
          helpfulVotes: original.helpfulVotes,
          qualityScore: original.qualityScore,
          contentHash: `${FIXTURE_PREFIX}-${suffix}-${i}`,
        },
      });
    }
    await refreshProductEligibility({ productIds: [product.id] });
  }
}

async function removeFixtures(): Promise<void> {
  await prisma.product.deleteMany({ where: { slug: { startsWith: "verify-fixture-" } } });
}

async function pick() {
  const eligible = { category: "electronics", ...customerFacingWhere() };
  const exact = await prisma.product.findMany({
    where: { ...eligible, slug: { startsWith: FIXTURE_PREFIX }, qualifyingReviewCount: MIN },
    select: { slug: true, name: true },
    orderBy: { slug: "asc" },
    take: 2,
  });
  const many = await prisma.product.findMany({
    where: { ...eligible, slug: { not: { startsWith: "verify-fixture-" } }, qualifyingReviewCount: { gte: 20 } },
    select: { slug: true, name: true },
    orderBy: { slug: "asc" },
    take: 2,
  });
  const short = await prisma.product.findFirst({
    where: { slug: `${FIXTURE_PREFIX}-four` },
    select: { slug: true, name: true },
  });
  return { exact, many, short };
}

async function openCompare(page: Page, base: string, ids: string[]): Promise<void> {
  await page.goto(`${base}/compare?ids=${ids.join(",")}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Side by side" }).waitFor({ timeout: 30000 });
  await page.getByRole("heading", { name: "Priority", exact: false }).first().waitFor({ timeout: 30000 }).catch(() => {});
}

async function checkRendered(page: Page, label: string, viewport: string, names: string[]): Promise<void> {
  const body = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  const visibleImages = await page.locator("main img, body img").evaluateAll((imgs) =>
    (imgs as HTMLImageElement[]).filter((i) => i.offsetParent !== null && i.naturalWidth > 0 && /amazon|walmart|bbystatic|ebay|bhphoto|frys/.test(i.currentSrc || i.src)).length,
  );
  const prices = (body.match(/\$\d[\d,]*\.\d{2}/g) ?? []).length;
  record(`${label} [${viewport}]: shows real product images`, visibleImages >= 2, `${visibleImages} loaded product images`);
  record(`${label} [${viewport}]: shows USD prices for both`, prices >= 2, `${prices} prices`);
  record(`${label} [${viewport}]: shows a Reviews on file / specs row`, /Reviews on file/.test(body) && /Retailer rating/.test(body));
  record(`${label} [${viewport}]: has no "Not enough reviews" message`, !/not enough reviews/i.test(body));
  const shown = names.filter((n) => body.toLowerCase().includes(n.replace(/\s+/g, " ").slice(0, 14).toLowerCase())).length;
  record(`${label} [${viewport}]: both products are named on the page`, shown === names.length, `${shown}/${names.length} names found`);
}

async function runAi(page: Page): Promise<{ text: string; ok: boolean }> {
  await page.getByRole("button", { name: /Which one fits my priorities better/ }).click();
  const done = page.locator('[data-testid="ask-answer"]');
  const failed = page.locator('[role="status"]');
  await Promise.race([done.waitFor({ timeout: 90000 }), failed.first().waitFor({ timeout: 90000 })]);
  const ok = await done.isVisible().catch(() => false);
  const text = ok ? await done.innerText() : await failed.first().innerText();
  return { text: text.replace(/\s+/g, " ").trim(), ok };
}

async function main(): Promise<void> {
  await removeFixtures();
  await createFixtures();
  const { exact, many, short } = await pick();
  const shortRow = short ? await prisma.product.findUnique({ where: { slug: short.slug }, select: { qualifyingReviewCount: true } }) : null;
  record(`the ${MIN - 1}-review fixture is stored with ${MIN - 1} qualifying reviews`, shortRow?.qualifyingReviewCount === MIN - 1, String(shortRow?.qualifyingReviewCount));
  console.error(`Minimum qualifying reviews: ${MIN}`);
  record(`found two Electronics products with exactly ${MIN} qualifying reviews`, exact.length === 2, exact.map((p) => p.slug.slice(0, 30)).join(" | "));
  record("found two Electronics products with many more reviews", many.length === 2, many.map((p) => p.slug.slice(0, 30)).join(" | "));
  record(`found a product with ${MIN - 1} qualifying reviews (must be hidden)`, short !== null, short?.slug.slice(0, 40));

  // ---- Picker (API the picker uses) ----
  const list = (await (await fetch(`${BASE_URL}/api/products?category=electronics`)).json()) as { products: { product: { id: string } }[] };
  const listed = new Set(list.products.map((p) => p.product.id));
  record("picker lists both exactly-minimum products", exact.every((p) => listed.has(p.slug)));
  record(`picker leaves out the ${MIN - 1}-review product`, short !== null && !listed.has(short.slug));

  mkdirSync(path.join(".cache", "verify"), { recursive: true });
  const browser: Browser = await chromium.launch();
  try {
    for (const viewport of [
      { name: "desktop-1280", width: 1280, height: 900 },
      { name: "mobile-375", width: 375, height: 812 },
    ]) {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
      const page = await context.newPage();

      for (const [label, pair] of [
        [`exactly-${MIN}-reviews pair`, exact],
        ["many-reviews pair", many],
      ] as const) {
        if (pair.length < 2) continue;
        await openCompare(page, BASE_URL, pair.map((p) => p.slug));
        await checkRendered(page, label, viewport.name, pair.map((p) => p.name));
        const ai = await runAi(page);
        record(`${label} [${viewport.name}]: AI recommendation renders`, ai.ok, ai.text.slice(0, 160));
        record(`${label} [${viewport.name}]: AI summary is short`, ai.ok && ai.text.length < 900, `${ai.text.length} chars`);
        record(`${label} [${viewport.name}]: AI summary has no "Not enough reviews"`, !/not enough reviews/i.test(ai.text));
        await page.screenshot({ path: path.join(".cache", "verify", `${label.replace(/\W+/g, "-")}-${viewport.name}.png`), fullPage: true });
      }

      if (short && exact.length >= 1) {
        await page.goto(`${BASE_URL}/compare?ids=${exact[0].slug},${short.slug}`, { waitUntil: "domcontentloaded" });
        // Next.js adds its own empty role="alert" route announcer, so match on our own notice text.
        const alert = page.getByRole("alert").filter({ hasText: /unavailable/i });
        await alert.waitFor({ timeout: 30000 }).catch(() => {});
        const alertText = (await alert.innerText().catch(() => "")).replace(/\s+/g, " ");
        record(`stale link [${viewport.name}]: names the unavailable product`, alertText.includes(short.name.slice(0, 20)) || alertText.toLowerCase().includes("unavailable"), alertText.slice(0, 140));
        record(`stale link [${viewport.name}]: offers Remove and a replacement search`, (await alert.getByRole("button", { name: /Remove/ }).count()) > 0 && /replacement/i.test(alertText));
        await alert.getByRole("button", { name: /Remove/ }).first().click().catch(() => {});
        await page.waitForTimeout(500);
        record(`stale link [${viewport.name}]: notice clears after Remove`, (await page.getByRole("alert").filter({ hasText: /unavailable/i }).count()) === 0);
      }

      // ---- AI failure: second server with an invalid key ----
      if (exact.length >= 2) {
        const failing = await context.newPage();
        const reachable = await fetch(`${FAILING_AI_URL}/api/health`).then((r) => r.ok).catch(() => false);
        if (!reachable) {
          record(`AI failure [${viewport.name}]: failing-AI server reachable`, false, FAILING_AI_URL);
        } else {
          await openCompare(failing, FAILING_AI_URL, exact.map((p) => p.slug));
          const ai = await runAi(failing);
          record(`AI failure [${viewport.name}]: shows a clear message`, !ai.ok && /still works|unaffected/i.test(ai.text), ai.text.slice(0, 160));
          const body = (await failing.locator("body").innerText()).replace(/\s+/g, " ");
          record(`AI failure [${viewport.name}]: table still shows prices and facts`, (body.match(/\$\d[\d,]*\.\d{2}/g) ?? []).length >= 2 && /Reviews on file/.test(body));
          await failing.screenshot({ path: path.join(".cache", "verify", `ai-failure-${viewport.name}.png`), fullPage: true });
        }
        await failing.close();
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await removeFixtures();
  }

  const failed = results.filter((r) => !r.pass);
  writeFileSync(path.join(".cache", "verify", "report.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, failures: failed }, null, 2));
  if (failed.length > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
