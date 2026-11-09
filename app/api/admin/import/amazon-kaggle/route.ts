import { NextResponse } from "next/server";
import {
  KaggleAmazonBatchSchema,
  KaggleAmazonConcurrentImportError,
  KaggleAmazonDisabledError,
  getKaggleAmazonStatus,
  ingestKaggleAmazonBatch,
} from "@/lib/datasets/kaggleAmazon";

export const runtime = "nodejs";

/**
 * Receives a batch of already-downloaded, already-parsed rows from the Kaggle Amazon
 * cloud worker (workers/kaggle-amazon-import/). This route never downloads anything
 * itself; it only validates and stages what the worker already pulled via kagglehub in
 * its own process. Protected by proxy.ts's admin-token gate on all /api/admin/* routes,
 * so the worker authenticates with the same ADMIN_ACCESS_TOKEN as a human using /admin.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const parsed = KaggleAmazonBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed.", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    const summary = await ingestKaggleAmazonBatch(parsed.data);
    return NextResponse.json(summary);
  } catch (error) {
    if (error instanceof KaggleAmazonDisabledError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof KaggleAmazonConcurrentImportError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof Error && error.message.includes("safety ceiling")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("amazon-kaggle import failed", error);
    return NextResponse.json({ error: "Import failed." }, { status: 502 });
  }
}

/** Status + resume-offset lookup, so a stateless cloud worker can ask "where did I leave
 * off" instead of relying on its own (ephemeral) local disk. */
export async function GET(request: Request) {
  const file = new URL(request.url).searchParams.get("file") ?? undefined;
  const status = await getKaggleAmazonStatus(file);
  return NextResponse.json(status);
}
