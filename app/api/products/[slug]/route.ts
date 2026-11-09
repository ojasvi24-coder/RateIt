import { NextResponse } from "next/server";
import { getAggregateRating, getProduct } from "@/lib/matching";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product || product.status !== "published") {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const rating = await getAggregateRating(slug);
  return NextResponse.json({ product, rating });
}
