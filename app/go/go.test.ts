import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { GET } from "./[slug]/route";

// Integration test on throwaway rows, deleted in afterAll.
const RUN = Date.now();
const GOOD = `test-go-good-${RUN}`;
const NO_ASIN = `test-go-noasin-${RUN}`;
const HIDDEN = `test-go-hidden-${RUN}`;

async function make(slug: string, status: string, asin: string | null) {
  await prisma.product.create({
    data: {
      slug, category: "electronics", name: `Go test ${slug}`, brand: "GoTest", summary: "Throwaway.", status,
      dataOrigin: "real_import", availabilityCountry: "US", priceCurrency: "USD", priceAmountCents: 1000, qualifyingReviewCount: 5,
      images: { create: [{ url: `https://m.media-amazon.com/images/I/${slug}.jpg`, kind: "official" }] },
      ...(asin ? { identifiers: { create: [{ type: "asin", value: asin }] } } : {}),
    },
  });
}
const call = (slug: string) => GET(new Request(`http://localhost/go/${slug}`), { params: Promise.resolve({ slug }) });

beforeAll(async () => {
  await make(GOOD, "published", `T${String(RUN).slice(-9)}`);
  await make(NO_ASIN, "published", null);
  await make(HIDDEN, "hidden", `H${String(RUN).slice(-9)}`);
});
afterAll(async () => {
  await prisma.product.deleteMany({ where: { slug: { startsWith: "test-go-" } } });
});

describe("shop redirect", () => {
  it("sends a customer-facing product to its Amazon listing, built from the stored ASIN", async () => {
    const response = await call(GOOD);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`https://www.amazon.com/dp/T${String(RUN).slice(-9)}`);
  });

  it("does not redirect a product with no ASIN, a hidden product, or an unknown one", async () => {
    for (const slug of [NO_ASIN, HIDDEN, "no-such-product"]) {
      const response = await call(slug);
      expect(response.status, slug).toBe(404);
      expect(response.headers.get("location")).toBeNull();
    }
  });
});
