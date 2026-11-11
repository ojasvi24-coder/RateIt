import { NextResponse } from "next/server";
import { getPopulatedCategories } from "@/lib/catalogStats";

/**
 * Only categories a shopper can actually browse into right now (see
 * getPopulatedCategories). Client components that list categories (Nav, /find's category
 * picker, the comparison picker) fetch this instead of the full static config list.
 */
export async function GET() {
  const categories = await getPopulatedCategories();
  return NextResponse.json({ categories });
}
