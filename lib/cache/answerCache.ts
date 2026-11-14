import { createHash } from "node:crypto";
import { getCache } from "@vercel/functions";

/**
 * Cache for generated answers (Ask RateIt, comparisons), on the hosting layer's Runtime Cache
 * (shared across instances on Vercel, in memory locally) with a process-local fallback if the
 * runtime cache cannot be reached. A hit costs no database query and no model call.
 *
 * Entries are tagged with the product slugs they were built from, so a community review write
 * can expire exactly the answers that depend on that product (`expireProductAnswers`). The key
 * also contains each product's review-data version, which changes on every community write, so a
 * stale answer cannot be served for new review data even if an expiry is missed.
 */

const NAMESPACE = "rateit-answers";
const TTL_SECONDS = 60 * 60 * 24;

const fallback = new Map<string, { value: unknown; tags: string[]; expires: number }>();

function runtimeCache() {
  try {
    return getCache({ namespace: NAMESPACE });
  } catch {
    return null;
  }
}

export interface AnswerKeyParts {
  slugs: string[];
  question: string;
  priorities: string[];
  budgetCents: number | null;
  promptVersion: string;
  /** Review-data version of each product, in the same order as `slugs` after sorting. */
  reviewVersions: Record<string, number>;
}

/** Same question in different casing, spacing or punctuation maps to the same key. */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function answerCacheKey(parts: AnswerKeyParts): string {
  const slugs = [...parts.slugs].sort();
  const canonical = JSON.stringify({
    s: slugs,
    q: normalizeQuestion(parts.question),
    p: [...parts.priorities].sort(),
    b: parts.budgetCents,
    v: parts.promptVersion,
    r: slugs.map((slug) => parts.reviewVersions[slug] ?? 0),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export const productTag = (slug: string): string => `product:${slug}`;

export async function readAnswer<T>(key: string): Promise<T | null> {
  const cache = runtimeCache();
  if (cache) {
    try {
      const value = await cache.get(key);
      if (value != null) return value as T;
    } catch {
      // fall through to the process-local copy
    }
  }
  const local = fallback.get(key);
  if (local && local.expires > Date.now()) return local.value as T;
  return null;
}

export async function writeAnswer(key: string, value: unknown, slugs: string[]): Promise<void> {
  const tags = slugs.map(productTag);
  fallback.set(key, { value, tags, expires: Date.now() + TTL_SECONDS * 1000 });
  const cache = runtimeCache();
  if (!cache) return;
  try {
    await cache.set(key, value, { ttl: TTL_SECONDS, tags, name: "ask-answer" });
  } catch {
    // the local copy still serves this instance
  }
}

/** Expires every cached answer that was built from this product. */
export async function expireProductAnswers(slug: string): Promise<void> {
  const tag = productTag(slug);
  for (const [key, entry] of fallback) if (entry.tags.includes(tag)) fallback.delete(key);
  const cache = runtimeCache();
  if (!cache) return;
  try {
    await cache.expireTag(tag);
  } catch {
    // version-keyed entries are unreachable after a write anyway
  }
}

export function clearLocalAnswerCache(): void {
  fallback.clear();
}
