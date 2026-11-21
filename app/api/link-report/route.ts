import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { linkReportLimiter, linkReportPerProductLimiter } from "@/lib/community/rateLimit";

export const runtime = "nodejs";

/** Marks a feedback row as a broken-link report, so scripts/catalog-link-reports.ts can find it. */
export const LINK_REPORT_KIND = "link-report";

/** Product ids on RateIt are lowercase slugs. Anything else is rejected before it is stored. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,199}$/;

/**
 * POST { slug }: a shopper says a product's Shop link led to a missing Amazon page. One small
 * insert, nothing read, and it is limited per address (and once per product per day) so it cannot
 * be used to flood the table. Reports do not hide anything by themselves: an operator reviews
 * them with `npm run catalog:link-reports`, which keeps one person's mistake or a prank from
 * removing a product.
 */
export async function POST(request: Request) {
  const address = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const slug = (body as { slug?: unknown } | null)?.slug;
  if (typeof slug !== "string" || !SLUG.test(slug)) {
    return NextResponse.json({ error: "slug must be a product id." }, { status: 400 });
  }

  const overall = linkReportLimiter.check(address);
  if (!overall.allowed) {
    return NextResponse.json({ error: "Too many reports from this connection. Try again later." }, { status: 429, headers: { "Retry-After": String(overall.retryAfterSeconds) } });
  }
  // The same person reporting the same product again changes nothing, so say thanks and store nothing.
  if (!linkReportPerProductLimiter.check(`${address}|${slug}`).allowed) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  try {
    await prisma.feedbackSubmission.create({
      data: { whatYouBought: slug, whereYouResearched: LINK_REPORT_KIND, whatWasConfusing: "The Shop link did not open a working Amazon page." },
    });
  } catch (error) {
    console.error("link report failed", error);
    return NextResponse.json({ error: "Could not save the report on this server." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
