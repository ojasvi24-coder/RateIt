import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSourceCoverage, publishEligibleRecords } from "@/lib/datasets/publish";

export const runtime = "nodejs";

const PublishRequestSchema = z.object({
  source: z.string().min(1),
  limit: z.number().int().positive().optional(),
  confirmLargeImport: z.boolean().optional(),
});

/**
 * Promotes staged DatasetImportRecord rows for one source into live Review rows a shopper
 * can see, gated by that source's existing SourceRule (never bypassed here). Protected by
 * proxy.ts's admin-token gate, same as every other /api/admin/* route.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsed = PublishRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed.", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    const summary = await publishEligibleRecords(parsed.data.source, {
      limit: parsed.data.limit,
      confirmLargeImport: parsed.data.confirmLargeImport,
    });
    // The one place with an active Next.js request-scoped store, so the only place that can
    // actually call revalidatePath; see the pathsToRevalidate doc comment in publish.ts.
    for (const path of summary.pathsToRevalidate) {
      revalidatePath(path);
    }
    return NextResponse.json(summary);
  } catch (error) {
    if (error instanceof Error && error.message.includes("safety ceiling")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("publish failed", error);
    return NextResponse.json({ error: "Publish failed." }, { status: 502 });
  }
}

/** Accurate staged/published/needs-review counts for a source, so /admin never has to
 * guess at coverage. */
export async function GET(request: Request) {
  const source = new URL(request.url).searchParams.get("source");
  if (!source) {
    return NextResponse.json({ error: "?source= is required." }, { status: 400 });
  }
  const coverage = await getSourceCoverage(source);
  return NextResponse.json(coverage);
}
