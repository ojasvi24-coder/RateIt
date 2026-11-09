import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Record<string, "ok" | "error"> = {};
  let overallOk = true;

  try {
    await prisma.product.count();
    checks.database = "ok";
  } catch {
    checks.database = "error";
    overallOk = false;
  }

  checks.ai_assistant = process.env.ANTHROPIC_API_KEY ? "ok" : "error";
  checks.admin = process.env.ADMIN_ACCESS_TOKEN ? "ok" : "error";

  return NextResponse.json(
    {
      status: overallOk ? "ok" : "error",
      timestamp: new Date().toISOString(),
      checks,
      note: "ai_assistant and admin report 'error' only to mean 'not configured', not that anything is broken; the app runs without either.",
    },
    { status: overallOk ? 200 : 503 },
  );
}
