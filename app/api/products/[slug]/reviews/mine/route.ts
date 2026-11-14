import { NextResponse } from "next/server";
import { measureQueries } from "@/lib/dbStats";
import { getAuthorKey } from "@/lib/community/identity";
import { getSession } from "@/lib/auth/session";
import { addressWriteLimiter, authorWriteLimiter } from "@/lib/community/rateLimit";
import { deleteCommunityReview, updateCommunityReview } from "@/lib/community/service";

export const runtime = "nodejs";

function clientAddress(request: Request): string {
  return (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
}

/** Rate limits and identifies the caller. Only a browser that already wrote a review has an author id. */
async function authorize(request: Request) {
  const address = addressWriteLimiter.check(clientAddress(request));
  if (!address.allowed) {
    return { response: NextResponse.json({ error: "Too many requests from this connection." }, { status: 429, headers: { "Retry-After": String(address.retryAfterSeconds) } }) };
  }
  const authorKey = await getAuthorKey();
  if (!authorKey) return { response: NextResponse.json({ error: "You have not written a review in this browser." }, { status: 404 }) };
  const author = authorWriteLimiter.check(authorKey);
  if (!author.allowed) {
    return { response: NextResponse.json({ error: "You are changing reviews too quickly." }, { status: 429, headers: { "Retry-After": String(author.retryAfterSeconds) } }) };
  }
  return { authorKey };
}

/** PATCH: edit the caller's own review of this product. */
export async function PATCH(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const auth = await authorize(request);
  if ("response" in auth && auth.response) return auth.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const session = await getSession();
  const flags = (body ?? {}) as { anonymous?: unknown };
  const meta = { authorName: session && flags.anonymous !== true ? session.name : null };
  const { result, statements } = await measureQueries(() => updateCommunityReview(slug, auth.authorKey!, body, meta));
  const headers = { "X-DB-Queries": String(statements) };
  if (result.ok) return NextResponse.json({ review: result.value }, { headers });
  const status = result.error === "invalid" ? 422 : 404;
  return NextResponse.json({ error: result.message ?? "Could not update the review.", code: result.error, field: result.field }, { status, headers });
}

/** DELETE: delete the caller's own review of this product. */
export async function DELETE(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const auth = await authorize(request);
  if ("response" in auth && auth.response) return auth.response;
  const { result, statements } = await measureQueries(() => deleteCommunityReview(slug, auth.authorKey!));
  const headers = { "X-DB-Queries": String(statements) };
  if (result.ok) return NextResponse.json({ deleted: true }, { headers });
  return NextResponse.json({ error: result.message ?? "Could not delete the review.", code: result.error }, { status: 404, headers });
}
