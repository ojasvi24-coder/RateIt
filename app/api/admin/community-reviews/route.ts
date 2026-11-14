import { NextResponse } from "next/server";
import { moderateCommunityReview } from "@/lib/community/service";

export const runtime = "nodejs";

/**
 * Moderation for community reviews: hide a review (it leaves every page, count and AI input) or
 * restore it. Reached only with the shared admin token: proxy.ts gates everything under
 * /api/admin, the same flow the import endpoints use.
 *
 *   POST /api/admin/community-reviews   { "reviewId": "...", "action": "hide" | "unhide" }
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const { reviewId, action } = (body ?? {}) as { reviewId?: unknown; action?: unknown };
  if (typeof reviewId !== "string" || (action !== "hide" && action !== "unhide")) {
    return NextResponse.json({ error: 'Send { "reviewId": string, "action": "hide" | "unhide" }.' }, { status: 400 });
  }
  const result = await moderateCommunityReview(reviewId, action);
  if (!result.ok) return NextResponse.json({ error: "Community review not found." }, { status: 404 });
  return NextResponse.json({ reviewId, status: result.value.status });
}
