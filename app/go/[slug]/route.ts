import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { customerFacingWhere } from "@/lib/matching/eligibility";

export const runtime = "nodejs";

/** Amazon's ASIN format. Checked before building the URL so only a real-looking id is ever used. */
const ASIN = /^[A-Z0-9]{10}$/;

/**
 * The Shop button's target: sends the shopper to the product's original listing, the Amazon page
 * the product and its reviews came from. The link is built from the stored ASIN on a fixed Amazon
 * address, so nothing a visitor types can change where it goes. The lookup runs only when someone
 * clicks (one small query), so showing a Shop button on a card costs the database nothing.
 * A product that is not customer-facing, or has no ASIN on file, returns 404 and no redirect.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await prisma.product.findFirst({
    where: { slug, ...customerFacingWhere() },
    select: { identifiers: { where: { type: "asin" }, select: { value: true }, take: 1 } },
  });
  const asin = product?.identifiers[0]?.value;
  if (!asin || !ASIN.test(asin)) {
    return NextResponse.json({ error: "No original listing is on file for this product." }, { status: 404 });
  }
  return NextResponse.redirect(`https://www.amazon.com/dp/${asin}`, {
    status: 302,
    headers: { "Cache-Control": "public, max-age=86400", "Referrer-Policy": "no-referrer" },
  });
}
