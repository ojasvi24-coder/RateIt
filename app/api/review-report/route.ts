import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { reviewReportLimiter, reviewReportPerReviewLimiter } from "@/lib/community/rateLimit";

export const runtime = "nodejs";

/** Marks a feedback row as a report of a community review, for scripts/catalog-review-reports.ts. */
export const REVIEW_REPORT_KIND = "review-report";

export const REPORT_REASONS = ["spam", "off_topic", "abusive", "seems_fake", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Review ids are lowercase letters and digits. Anything else is rejected before it is stored. */
const REVIEW_ID = /^[a-z0-9]{20,32}$/;

/**
 * POST { reviewId, reason }: a reader says a community review does not belong. One small insert,
 * nothing read, limited per address (and once per review per day). A report hides nothing by
 * itself: an operator reviews them with `npm run catalog:review-reports`, so one person's click or
 * a prank cannot remove someone's review. Stores the review id and the reason, not who reported.
 */
export async function POST(request: Request) {
  const address = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const { reviewId, reason } = (body ?? {}) as { reviewId?: unknown; reason?: unknown };
  if (typeof reviewId !== "string" || !REVIEW_ID.test(reviewId)) {
    return NextResponse.json({ error: "reviewId must be a review id." }, { status: 400 });
  }
  if (typeof reason !== "string" || !(REPORT_REASONS as readonly string[]).includes(reason)) {
    return NextResponse.json({ error: `reason must be one of: ${REPORT_REASONS.join(", ")}.` }, { status: 400 });
  }

  const overall = reviewReportLimiter.check(address);
  if (!overall.allowed) {
    return NextResponse.json({ error: "Too many reports from this connection. Try again later." }, { status: 429, headers: { "Retry-After": String(overall.retryAfterSeconds) } });
  }
  // The same person reporting the same review again changes nothing, so say thanks and store nothing.
  if (!reviewReportPerReviewLimiter.check(`${address}|${reviewId}`).allowed) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  try {
    await prisma.feedbackSubmission.create({ data: { whatYouBought: reviewId, whereYouResearched: REVIEW_REPORT_KIND, whatWasConfusing: reason } });
  } catch (error) {
    console.error("review report failed", error);
    return NextResponse.json({ error: "Could not save the report on this server." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
