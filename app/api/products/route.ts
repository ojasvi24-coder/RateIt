import { NextResponse } from "next/server";
import { isKnownCategory, productsForCategory } from "@/lib/matching";
import { aggregateRatingsBySlug } from "@/lib/matching/ratingsBulk";
import { CATALOG_CACHE_HEADERS } from "@/lib/cacheHeaders";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category");
  const subcategoryKey = searchParams.get("subcategory") ?? undefined;

  if (!category || !isKnownCategory(category)) {
    return NextResponse.json({ error: "category is required and must be a known category id" }, { status: 400 });
  }

  const products = await productsForCategory(category, { subcategoryKey });
  // Bulk-fetch every product's rating data in a couple of queries instead of running
  // getAggregateRating (two queries each) once per product: a category can now hold
  // 1,000+ real imported products, where the old per-product loop took tens of seconds.
  const ratingsBySlug = await aggregateRatingsBySlug(products.map((p) => p.id));
  const withRatings = products.map((product) => ({
    product,
    rating: ratingsBySlug.get(product.id) ?? { average: null, sampleSize: 0, totalReviews: 0 },
  }));

  return NextResponse.json({ products: withRatings }, { headers: CATALOG_CACHE_HEADERS });
}
