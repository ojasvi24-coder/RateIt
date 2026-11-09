import { NextResponse } from "next/server";
import { getAggregateRating, isKnownCategory, productsForCategory } from "@/lib/matching";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category");

  if (!category || !isKnownCategory(category)) {
    return NextResponse.json({ error: "category is required and must be a known category id" }, { status: 400 });
  }

  const products = await productsForCategory(category);
  const withRatings = await Promise.all(
    products.map(async (product) => ({
      product,
      rating: await getAggregateRating(product.id),
    })),
  );

  return NextResponse.json({ products: withRatings });
}
