import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { customerFacingWhere, hiddenReasons, isCustomerFacingEligible } from "@/lib/matching/eligibility";
import { getProduct, productsForCategory, reviewsForProduct } from "@/lib/matching";
import { refreshProductEligibility } from "@/lib/catalog/refreshEligibility";
import { getMinQualifyingReviews } from "@/lib/catalog/config";

// Integration test against the real database (same convention as publish.test.ts).
// One throwaway product is put through every way of being ineligible, checked on every
// customer-facing read path, then repaired and checked again. Deleted in afterAll.

const RUN_ID = Date.now();
const SLUG = `test-eligibility-product-${RUN_ID}`;
const PROVIDER = `test_eligibility_${RUN_ID}`;
const GOOD_IMAGE = "https://m.media-amazon.com/images/I/test-eligibility.jpg";

const REVIEW_TEXTS = [
  "The battery lasts about 9 hours of video playback and charges fully in under two hours.",
  "My left earcup cracked after three months of daily use in a gym bag, otherwise the fit is fine.",
  "Connecting over bluetooth took ten seconds and the signal stayed stable across my whole apartment.",
  "The screen is bright enough outdoors but the speaker volume tops out lower than my old model.",
  "After two weeks of commuting the cushion still feels comfortable and the noise cancelling works.",
  "Setup took five minutes, the cable is long enough, and the microphone sounds clear on calls.",
];

let productId = "";
let imageId = "";
let reviewIds: string[] = [];

function hashFor(text: string): string {
  return createHash("sha256").update(`${productId}|${PROVIDER}|${text}`).digest("hex");
}

async function addReview(text: string): Promise<string> {
  const review = await prisma.review.create({
    data: {
      productId,
      sourceProvider: PROVIDER,
      sourceName: "Test",
      text,
      contentHash: hashFor(text) + Math.random(),
      externalReviewId: `${PROVIDER}:${Math.random()}`,
    },
  });
  return review.id;
}

async function refresh(): Promise<void> {
  await refreshProductEligibility({ productIds: [productId] });
}

/** True only if the product shows up on every customer-facing read path. */
async function visibleEverywhere(): Promise<boolean> {
  const viaFilter = (await prisma.product.count({ where: { slug: SLUG, ...customerFacingWhere() } })) === 1;
  const viaDirectLink = (await getProduct(SLUG)) !== null;
  const viaCategoryPage = (await productsForCategory("electronics")).some((p) => p.id === SLUG);
  const viaReviews = (await reviewsForProduct(SLUG)).length > 0;
  const row = await prisma.product.findUniqueOrThrow({ where: { slug: SLUG }, include: { images: true } });
  const viaMemoryGate = isCustomerFacingEligible(row);
  // Every path must agree. A split vote would mean two inconsistent gates.
  const votes = [viaFilter, viaDirectLink, viaCategoryPage, viaReviews, viaMemoryGate];
  expect(new Set(votes).size, `paths disagree: ${JSON.stringify(votes)}`).toBe(1);
  return votes[0];
}

beforeAll(async () => {
  const product = await prisma.product.create({
    data: {
      slug: SLUG,
      category: "electronics",
      name: "Eligibility Test Headphones",
      brand: "EligibilityTestBrand",
      summary: "Throwaway product for eligibility tests, deleted in afterAll.",
      status: "published",
      dataOrigin: "real_import",
      availabilityCountry: "US",
      priceCurrency: "USD",
      priceAmountCents: 1999,
      images: { create: [{ url: GOOD_IMAGE, kind: "official" }] },
    },
    include: { images: true },
  });
  productId = product.id;
  imageId = product.images[0].id;
});

beforeEach(async () => {
  // Reset to the fully eligible state before every case.
  await prisma.product.update({
    where: { id: productId },
    data: {
      status: "published",
      dataOrigin: "real_import",
      availabilityCountry: "US",
      priceCurrency: "USD",
      priceAmountCents: 1999,
    },
  });
  await prisma.productImage.update({
    where: { id: imageId },
    data: { url: GOOD_IMAGE, kind: "official", broken: false },
  });
  await prisma.review.deleteMany({ where: { productId } });
  reviewIds = [];
  for (const text of REVIEW_TEXTS.slice(0, getMinQualifyingReviews())) reviewIds.push(await addReview(text));
  await refresh();
});

afterAll(async () => {
  await prisma.review.deleteMany({ where: { sourceProvider: PROVIDER } });
  await prisma.product.delete({ where: { slug: SLUG } }).catch(() => {});
});

describe("customer-facing eligibility", () => {
  it("shows a product that has price, image and enough reviews, on every path", async () => {
    expect(await visibleEverywhere()).toBe(true);
    const row = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    expect(row.qualifyingReviewCount).toBe(getMinQualifyingReviews());
  });

  const defects: { name: string; reason: string; break: () => Promise<void>; repair: () => Promise<void> }[] = [
    {
      name: "no price",
      reason: "no_valid_usd_price",
      break: async () => void (await prisma.product.update({ where: { id: productId }, data: { priceAmountCents: null } })),
      repair: async () => void (await prisma.product.update({ where: { id: productId }, data: { priceAmountCents: 1999 } })),
    },
    {
      name: "a zero price",
      reason: "no_valid_usd_price",
      break: async () => void (await prisma.product.update({ where: { id: productId }, data: { priceAmountCents: 0 } })),
      repair: async () => void (await prisma.product.update({ where: { id: productId }, data: { priceAmountCents: 1999 } })),
    },
    {
      name: "a non-USD currency",
      reason: "no_valid_usd_price",
      break: async () => void (await prisma.product.update({ where: { id: productId }, data: { priceCurrency: "INR" } })),
      repair: async () => void (await prisma.product.update({ where: { id: productId }, data: { priceCurrency: "USD" } })),
    },
    {
      name: "a placeholder image",
      reason: "no_working_image",
      break: async () => void (await prisma.productImage.update({ where: { id: imageId }, data: { kind: "placeholder" } })),
      repair: async () => void (await prisma.productImage.update({ where: { id: imageId }, data: { kind: "official" } })),
    },
    {
      name: "an image URL that looks like a placeholder",
      reason: "no_working_image",
      break: async () =>
        void (await prisma.productImage.update({
          where: { id: imageId },
          data: { url: "https://m.media-amazon.com/images/G/01/x-site/no-image-available.png" },
        })),
      repair: async () => void (await prisma.productImage.update({ where: { id: imageId }, data: { url: GOOD_IMAGE, broken: false } })),
    },
    {
      name: "an image the network check flagged as broken",
      reason: "no_working_image",
      break: async () => void (await prisma.productImage.update({ where: { id: imageId }, data: { broken: true } })),
      repair: async () => void (await prisma.productImage.update({ where: { id: imageId }, data: { broken: false } })),
    },
    {
      name: "an image on a host the site cannot render",
      reason: "no_working_image",
      break: async () => void (await prisma.productImage.update({ where: { id: imageId }, data: { url: "https://example.com/a.jpg" } })),
      repair: async () => void (await prisma.productImage.update({ where: { id: imageId }, data: { url: GOOD_IMAGE } })),
    },
    {
      name: "one review too few",
      reason: "too_few_reviews",
      break: async () => void (await prisma.review.delete({ where: { id: reviewIds[0] } })),
      repair: async () => void (await addReview(REVIEW_TEXTS[REVIEW_TEXTS.length - 1])),
    },
    {
      name: "a duplicate review standing in for a distinct one",
      reason: "too_few_reviews",
      break: async () => {
        await prisma.review.delete({ where: { id: reviewIds[0] } });
        await addReview(REVIEW_TEXTS[1].toUpperCase());
      },
      repair: async () => void (await addReview(REVIEW_TEXTS[REVIEW_TEXTS.length - 1])),
    },
    {
      name: "a generic review standing in for a substantive one",
      reason: "too_few_reviews",
      break: async () => {
        await prisma.review.delete({ where: { id: reviewIds[0] } });
        await addReview("Great product, would buy again, highly recommend it to everyone.");
      },
      repair: async () => void (await addReview(REVIEW_TEXTS[REVIEW_TEXTS.length - 1])),
    },
    {
      name: "unverified U.S. availability",
      reason: "not_us_verified",
      break: async () => void (await prisma.product.update({ where: { id: productId }, data: { availabilityCountry: null } })),
      repair: async () => void (await prisma.product.update({ where: { id: productId }, data: { availabilityCountry: "US" } })),
    },
    {
      name: "draft status",
      reason: "not_published",
      break: async () => void (await prisma.product.update({ where: { id: productId }, data: { status: "draft" } })),
      repair: async () => void (await prisma.product.update({ where: { id: productId }, data: { status: "published" } })),
    },
  ];

  for (const defect of defects) {
    it(`hides a product with ${defect.name} everywhere, and shows it again after repair`, async () => {
      await defect.break();
      await refresh();
      expect(await visibleEverywhere()).toBe(false);
      const row = await prisma.product.findUniqueOrThrow({ where: { id: productId }, include: { images: true } });
      expect(hiddenReasons(row)).toContain(defect.reason);

      // The source records stay in the database for repair and re-import.
      expect(await prisma.product.count({ where: { slug: SLUG } })).toBe(1);
      expect(await prisma.review.count({ where: { productId } })).toBeGreaterThan(0);

      await defect.repair();
      await refresh();
      expect(await visibleEverywhere()).toBe(true);
    });
  }

  it("hides fictional demo data even when everything else is in order", async () => {
    await prisma.product.update({ where: { id: productId }, data: { dataOrigin: "fictional_seed" } });
    expect(await visibleEverywhere()).toBe(false);
  });
});
