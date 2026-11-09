import { NextResponse } from "next/server";
import { z } from "zod";
import { manualImportAdapter } from "@/lib/ingestion/adapters/manual-import";
import { runIngestion } from "@/lib/ingestion/engine";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  let rows;
  try {
    rows = await manualImportAdapter.fetchRaw(body);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Validation failed.", issues: error.issues }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not parse import payload." }, { status: 400 });
  }

  const summary = await runIngestion("manual_import", rows);
  return NextResponse.json(summary);
}
