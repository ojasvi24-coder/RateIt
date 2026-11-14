import { NextResponse } from "next/server";
import { signUp } from "@/lib/auth/service";
import { startSession } from "@/lib/auth/session";
import { signupLimiter } from "@/lib/community/rateLimit";

export const runtime = "nodejs";

/** POST { email, password, displayName }: create an account and sign in. Optional; nothing on the site requires it. */
export async function POST(request: Request) {
  const address = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const limit = signupLimiter.check(address);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many sign ups from this connection. Try again later." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const result = await signUp(body);
  if (!result.ok) return NextResponse.json({ error: result.error, field: result.field }, { status: result.status });
  await startSession(result.session);
  return NextResponse.json({ user: { name: result.session.name } }, { status: 201 });
}
