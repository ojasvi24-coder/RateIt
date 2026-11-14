import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";

/**
 * Who wrote a community review. Accounts are optional (lib/auth). A signed-in visitor is
 * identified by their account. Anyone else is identified by the browser: it gets a random,
 * unguessable author id in an httpOnly cookie the first time it writes. The database
 * stores only a SHA-256 hash of it, and (product, hash) is unique, which is what makes
 * "one review per product, editable and deletable by its author" true without accounts.
 *
 * Limits, stated plainly: the review belongs to the browser, not to a person. Clearing cookies or
 * switching browser loses the ability to edit or delete it, and does allow a second review of the
 * same product (the rate limits and the substance check on what counts are the brake on abuse). A
 * real auth provider is the documented path in DECISIONS.md; when one exists, authorKey should
 * hold its user id instead and nothing else here changes.
 */

export const AUTHOR_COOKIE = "rateit_author";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;
const SALT = process.env.AUTHOR_KEY_SALT ?? "rateit-community-author-v1";

export function hashAuthorId(id: string): string {
  return createHash("sha256").update(`${SALT}:${id}`).digest("hex");
}

const VALID_ID = /^[a-f0-9]{48}$/;

/** Signed in: the review belongs to the account, so it can be edited or deleted from any device. */
export interface AuthorContext {
  authorKey: string;
  userId: string | null;
  /** The signed-in display name, or null for an anonymous browser. */
  accountName: string | null;
}

/** The hashed author key for this browser, or null if it has never written a review. A signed-in
 * visitor is identified by their account instead of the browser cookie. */
export async function getAuthorKey(): Promise<string | null> {
  const session = await getSession();
  if (session) return hashAuthorId(`user:${session.userId}`);
  const id = (await cookies()).get(AUTHOR_COOKIE)?.value;
  return id && VALID_ID.test(id) ? hashAuthorId(id) : null;
}

/** The hashed author key for this browser, creating and setting the cookie if needed. */
export async function ensureAuthorKey(): Promise<string> {
  return (await ensureAuthor()).authorKey;
}

export async function ensureAuthor(): Promise<AuthorContext> {
  const session = await getSession();
  if (session) return { authorKey: hashAuthorId(`user:${session.userId}`), userId: session.userId, accountName: session.name };
  const jar = await cookies();
  const existing = jar.get(AUTHOR_COOKIE)?.value;
  if (existing && VALID_ID.test(existing)) return { authorKey: hashAuthorId(existing), userId: null, accountName: null };
  const id = randomBytes(24).toString("hex");
  jar.set(AUTHOR_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
  });
  return { authorKey: hashAuthorId(id), userId: null, accountName: null };
}
