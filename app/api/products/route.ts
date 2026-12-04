import { NextResponse } from "next/server";
import { isKnownCategory, productsForCategory } from "@/lib/matching";
import { aggregateRatingsBySlug } from "@/lib/matching/ratingsBulk";
import { CATALOG_CACHE_HEADERS } from "@/lib/cacheHeaders";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { getCategoryConfig } from "@/lib/matching/categories";
import { mentionCount } from "@/lib/ranking/evidence";
import { strongTopics } from "@/lib/compareCoverage";
import { ttlMemo } from "@/lib/cache/memo";

/** A category's product list and ratings, kept in memory for five minutes per server instance (the
 * CDN already serves responses that old). Find and Compare ask for it on every visit, and it is the
 * largest read left on those pages. */
const loadList = ttlMemo(
  async (category: Parameters<typeof productsForCategory>[0], subcategoryKey?: string) => {
    const products = await productsForCategory(category, { subcategoryKey });
    // Bulk-fetch every product's rating data in a couple of queries instead of running
    // getAggregateRating (two queries each) once per product.
    const ratingsBySlug = await aggregateRatingsBySlug(products.map((p) => p.id));
    return { products, ratingsBySlug };
  },
  5 * 60 * 1000,
  (category, subcategoryKey) => `${category}|${subcategoryKey ?? ""}`,
);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category");
  const subcategoryKey = searchParams.get("subcategory") ?? undefined;

  if (!category || !isKnownCategory(category)) {
    return NextResponse.json({ error: "category is required and must be a known category id" }, { status: 400 });
  }

  const { products, ratingsBySlug } = await loadList(category, subcategoryKey);
  // The topics each product's reviews cover best ("strong on comfort, sound"), from the in-memory
  // category index: no extra database read once that index is warm.
  const index = await getCategoryIndex(category);
  const bySlug = new Map(index.products.map((p) => [p.slug, p]));
  const defs = getCategoryConfig(category).priorities;
  const withRatings = products.map((product) => {
    const entry = bySlug.get(product.id);
    const counts = entry ? Object.fromEntries(defs.map((d) => [d.attribute, mentionCount(entry.evidence[d.attribute])])) : {};
    return {
      product,
      rating: ratingsBySlug.get(product.id) ?? { average: null, sampleSize: 0, totalReviews: 0 },
      strengths: strongTopics(counts, defs),
    };
  });

  return NextResponse.json({ products: withRatings }, { headers: CATALOG_CACHE_HEADERS });
}
