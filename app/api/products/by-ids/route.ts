import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { mapProduct } from "@/lib/matching";
import { aggregateRatingsBySlug } from "@/lib/matching/ratingsBulk";

export const runtime = "nodejs";

const MAX_IDS = 30;

/**
 * GET ?ids=a,b,c: the products (with their ratings) for a list of ids, in the order asked. Used by
 * the Saved page. It is three queries in total however many ids are asked for (the products, then
 * their ids and rating totals), instead of three per product. Products that are no longer
 * customer-facing are left out rather than shown.
 */
export async function GET(request: Request) {
  const ids = [...new Set((new URL(request.url).searchParams.get("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean))].slice(0, MAX_IDS);
  if (ids.length === 0) return NextResponse.json({ products: [] });

  const rows = await prisma.product.findMany({ where: { slug: { in: ids }, ...customerFacingWhere() }, include: { images: true } });
  const products = rows.map(mapProduct);
  const ratings = await aggregateRatingsBySlug(products.map((p) => p.id));
  const order = new Map(ids.map((id, i) => [id, i]));
  const result = products
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .map((product) => ({ product, rating: ratings.get(product.id) ?? { average: null, sampleSize: 0, totalReviews: 0 } }));
  return NextResponse.json({ products: result }, { headers: { "Cache-Control": "private, max-age=60" } });
}
