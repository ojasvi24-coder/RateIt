import { NextResponse } from "next/server";
import { endSession } from "@/lib/auth/session";

export const runtime = "nodejs";

/** POST: sign out. Anonymous reviews written from this browser are unaffected. */
export async function POST() {
  await endSession();
  return NextResponse.json({ ok: true });
}
