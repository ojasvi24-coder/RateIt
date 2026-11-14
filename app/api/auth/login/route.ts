import { NextResponse } from "next/server";
import { signIn } from "@/lib/auth/service";
import { startSession } from "@/lib/auth/session";
import { normalizeEmail } from "@/lib/auth/validation";
import { loginAddressLimiter, loginEmailLimiter } from "@/lib/community/rateLimit";

export const runtime = "nodejs";

/** POST { email, password }: sign in. Limited per address and per email so passwords cannot be guessed at. */
export async function POST(request: Request) {
  const address = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const email = normalizeEmail((body as { email?: unknown } | null)?.email) ?? "invalid";
  const byAddress = loginAddressLimiter.check(address);
  const byEmail = loginEmailLimiter.check(email);
  if (!byAddress.allowed || !byEmail.allowed) {
    const wait = Math.max(byAddress.retryAfterSeconds, byEmail.retryAfterSeconds);
    return NextResponse.json({ error: "Too many sign in attempts. Try again in a few minutes." }, { status: 429, headers: { "Retry-After": String(wait) } });
  }
  const result = await signIn(body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  await startSession(result.session);
  return NextResponse.json({ user: { name: result.session.name } });
}
