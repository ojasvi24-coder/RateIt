import { NextResponse } from "next/server";
import { measureQueries } from "@/lib/dbStats";
import { prisma } from "@/lib/db";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { getAuthorKey, ensureAuthor } from "@/lib/community/identity";
import { addressWriteLimiter, authorWriteLimiter } from "@/lib/community/rateLimit";
import { createCommunityReview, listCommunityReviews } from "@/lib/community/service";
import { loadImportedReviewPage, REVIEW_PAGE_SIZE } from "@/lib/products/detail";

export const runtime = "nodejs";

function clientAddress(request: Request): string {
  return (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
}

function withStats<T>(body: T, statements: number, init?: ResponseInit) {
  return NextResponse.json(body, { ...init, headers: { ...(init?.headers ?? {}), "X-DB-Queries": String(statements) } });
}

/**
 * GET: one page of reviews, fetched only when a visitor asks for more. `source=imported` (the
 * default) pages through imported reviews strongest first, optionally filtered by `stars`;
 * `source=community` pages through community reviews newest first. Reading is public.
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const page = Math.max(0, Math.min(200, Number.parseInt(url.searchParams.get("page") ?? "0", 10) || 0));
  const source = url.searchParams.get("source") === "community" ? "community" : "imported";
  const starsRaw = Number.parseInt(url.searchParams.get("stars") ?? "", 10);
  const stars = starsRaw >= 1 && starsRaw <= 5 ? starsRaw : null;

  const { result, statements } = await measureQueries(async () => {
    const product = await prisma.product.findFirst({ where: { slug, ...customerFacingWhere() }, select: { id: true } });
    if (!product) return null;
    if (source === "community") {
      return listCommunityReviews(product.id, await getAuthorKey(), page, REVIEW_PAGE_SIZE);
    }
    return loadImportedReviewPage(product.id, slug, page, stars);
  });
  if (!result) return withStats({ error: "Product not found." }, statements, { status: 404 });
  return withStats(result, statements);
}

/** POST: write the caller's one review of this product. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  const address = addressWriteLimiter.check(clientAddress(request));
  if (!address.allowed) {
    return NextResponse.json({ error: "Too many reviews from this connection. Try again later." }, { status: 429, headers: { "Retry-After": String(address.retryAfterSeconds) } });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const { authorKey, userId, accountName } = await ensureAuthor();
  const flags = (body ?? {}) as { anonymous?: unknown };
  const meta = { userId, authorName: accountName && flags.anonymous !== true ? accountName : null };
  const author = authorWriteLimiter.check(authorKey);
  if (!author.allowed) {
    return NextResponse.json({ error: "You are posting too quickly. Try again in a few minutes." }, { status: 429, headers: { "Retry-After": String(author.retryAfterSeconds) } });
  }

  const { result, statements } = await measureQueries(() => createCommunityReview(slug, authorKey, body, meta));
  if (result.ok) return withStats({ review: result.value }, statements, { status: 201 });
  const status = result.error === "not_found" ? 404 : result.error === "already_reviewed" ? 409 : 422;
  return withStats({ error: result.message ?? "Could not save the review.", code: result.error, field: result.field }, statements, { status });
}
