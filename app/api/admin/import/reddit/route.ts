import { NextResponse } from "next/server";
import { z } from "zod";
import { redditAdapter, RedditFetchError, RedditNotConfiguredError } from "@/lib/ingestion/adapters/reddit";
import { ConcurrentImportError, runIngestion, SourceNotPermittedError } from "@/lib/ingestion/engine";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const { postUrl } = (body ?? {}) as { postUrl?: unknown };

  let rows;
  try {
    rows = await redditAdapter.fetchRaw(body);
  } catch (error) {
    if (error instanceof RedditNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof RedditFetchError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "postUrl and productId are required.", issues: error.issues }, { status: 400 });
    }
    console.error("reddit import failed", error);
    return NextResponse.json({ error: "Reddit import failed." }, { status: 502 });
  }

  try {
    const summary = await runIngestion("reddit", rows, {
      sourceRef: typeof postUrl === "string" ? postUrl : undefined,
    });
    return NextResponse.json(summary);
  } catch (error) {
    if (error instanceof ConcurrentImportError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof SourceNotPermittedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    throw error;
  }
}
