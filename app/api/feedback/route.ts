import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const { whatYouBought, whereYouResearched, whatWasConfusing } = (body ?? {}) as {
    whatYouBought?: unknown;
    whereYouResearched?: unknown;
    whatWasConfusing?: unknown;
  };

  if (
    typeof whatYouBought !== "string" ||
    typeof whereYouResearched !== "string" ||
    typeof whatWasConfusing !== "string" ||
    whatYouBought.trim().length === 0
  ) {
    return NextResponse.json(
      { error: "whatYouBought, whereYouResearched, and whatWasConfusing are required strings." },
      { status: 400 },
    );
  }

  try {
    await prisma.feedbackSubmission.create({
      data: { whatYouBought, whereYouResearched, whatWasConfusing },
    });
  } catch (error) {
    console.error("feedback submission failed", error);
    return NextResponse.json({ error: "Could not save feedback on this server." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
