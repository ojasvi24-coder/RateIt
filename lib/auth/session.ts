import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * A signed session cookie. It carries the user id, display name and an expiry, signed with
 * HMAC-SHA256, so reading "who is signed in" costs no database query. Set AUTH_SECRET in
 * production; without it the secret is derived from DATABASE_URL, which is also secret and
 * stable, so sessions still work. Signing out clears the cookie; a stolen cookie stays valid
 * until it expires (30 days), the usual trade-off of a stateless session.
 */

export const SESSION_COOKIE = "rateit_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export interface Session {
  userId: string;
  name: string;
}

function secret(): string {
  return process.env.AUTH_SECRET ?? `rateit-session:${process.env.DATABASE_URL ?? "development"}`;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function encodeSession(session: Session, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ u: session.userId, n: session.name, e: now + MAX_AGE_SECONDS * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(token: string | undefined, now = Date.now()): Session | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const a = Buffer.from(signature);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; n?: unknown; e?: unknown };
    if (typeof data.u !== "string" || typeof data.n !== "string" || typeof data.e !== "number" || data.e < now) return null;
    return { userId: data.u, name: data.n };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  return decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
}

export async function startSession(session: Session): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, encodeSession(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
