import { NextResponse } from "next/server";
import { getPopulatedCategories } from "@/lib/catalogStats";
import { CATALOG_CACHE_HEADERS } from "@/lib/cacheHeaders";

/**
 * Only categories a shopper can actually browse into right now (see
 * getPopulatedCategories). Client components that list categories (Nav, /find's category
 * picker, the comparison picker) fetch this instead of the full static config list.
 */
export async function GET() {
  const categories = await getPopulatedCategories();
  return NextResponse.json({ categories }, { headers: CATALOG_CACHE_HEADERS });
}
