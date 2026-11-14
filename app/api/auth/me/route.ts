import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";

export const runtime = "nodejs";

/** GET: who is signed in. Reads the signed cookie only, so it sends no database query. */
export async function GET() {
  const session = await getSession();
  return NextResponse.json({ user: session ? { name: session.name } : null }, { headers: { "Cache-Control": "private, no-store", "X-DB-Queries": "0" } });
}
