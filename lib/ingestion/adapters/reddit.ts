import { z } from "zod";
import type { RawImportReview, SourceAdapter } from "@/lib/ingestion/types";
import { assertSafeUrl, UnsafeUrlError } from "@/lib/security/ssrf";

/**
 * Reddit review collector. Unlike the Amazon/Google stubs, this is a real, working
 * adapter against Reddit's official Data API (OAuth2, oauth.reddit.com), not HTML
 * scraping or browser automation, per CLAUDE.md's "no scraping of live marketplaces"
 * rule. It still reports itself as not configured until real credentials are set, and it
 * never substitutes invented data: a failed or unauthorized call throws, it does not fall
 * back to anything fabricated.
 *
 * Operator input is a public Reddit post URL plus the RateIt product slug that post's
 * comments should be attached to. Reddit has no product identifiers (no GTIN/ASIN
 * equivalent), so automatic product matching by keyword is not attempted: the operator
 * states the product explicitly, same as this project's confidence-over-guessing rule.
 *
 * Verified against Reddit's own API wiki and current third-party reporting as of this
 * writing (Nov 2026), not independently confirmed against a signed Reddit agreement:
 * - Token endpoint: POST https://www.reddit.com/api/v1/access_token, HTTP Basic auth with
 *   client id/secret, grant_type=client_credentials for script/app-only access.
 * - A unique, descriptive User-Agent is required (Reddit's wiki example format:
 *   "<platform>:<app id>:<version> (by /u/<username>)"); generic default user agents are
 *   throttled hard. Never spoof a browser or another bot's user agent.
 *   See https://github.com/reddit/reddit/wiki/API
 * - Free-tier OAuth rate limit is reported around 100 queries/minute, but responses carry
 *   authoritative X-Ratelimit-Used/Remaining/Reset headers; this adapter reads those
 *   instead of hardcoding a number.
 * - Self-service app registration has reportedly tightened and commercial use may need a
 *   separate agreement with Reddit. Verify current Developer Terms and Data API Terms at
 *   redditinc.com before relying on this for anything beyond personal/research use.
 */

const REDDIT_HOSTS = new Set(["reddit.com", "www.reddit.com", "old.reddit.com"]);
const TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const API_BASE = "https://oauth.reddit.com";
const MAX_COMMENTS = 200;
const FETCH_TIMEOUT_MS = 10_000;
const IMAGE_EXTENSION = /\.(jpe?g|png|gif|webp)$/i;

export const RedditImportInputSchema = z.object({
  postUrl: z.string().url(),
  productId: z.string().min(1).describe("RateIt product slug these comments belong to."),
});
export type RedditImportInput = z.infer<typeof RedditImportInputSchema>;

export class RedditNotConfiguredError extends Error {
  constructor() {
    super(
      "Reddit adapter is not configured. Set REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, and " +
        "REDDIT_USER_AGENT. See README for the exact app registration steps.",
    );
    this.name = "RedditNotConfiguredError";
  }
}

export class RedditFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RedditFetchError";
  }
}

function env() {
  return {
    clientId: process.env.REDDIT_CLIENT_ID,
    clientSecret: process.env.REDDIT_CLIENT_SECRET,
    userAgent: process.env.REDDIT_USER_AGENT,
  };
}

function isConfigured(): boolean {
  const { clientId, clientSecret, userAgent } = env();
  return Boolean(clientId && clientSecret && userAgent);
}

/** Extracts a bare post id (e.g. "abc123") from a public Reddit post URL, after checking
 * the URL's host against an explicit allowlist. This is the only operator-controlled
 * input that reaches a network call: we never fetch the submitted URL itself, only use it
 * to derive an id we then ask Reddit's own API for, so this cannot be turned into an
 * arbitrary-URL fetcher or an SSRF vector. */
export function extractRedditPostId(postUrl: string): string {
  let url: URL;
  try {
    url = new URL(postUrl);
  } catch {
    throw new RedditFetchError("Not a valid URL.");
  }
  if (!REDDIT_HOSTS.has(url.hostname.toLowerCase())) {
    throw new RedditFetchError(
      `Only reddit.com post links are supported. Got host "${url.hostname}".`,
    );
  }
  const match = /\/comments\/([a-z0-9]{1,10})(?:\/|$)/i.exec(url.pathname);
  if (!match) {
    throw new RedditFetchError(
      "Could not find a post id in that URL. Expected a link like " +
        "https://www.reddit.com/r/<subreddit>/comments/<id>/...",
    );
  }
  return match[1];
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  const { clientId, clientSecret, userAgent } = env();
  if (!clientId || !clientSecret || !userAgent) throw new RedditNotConfiguredError();

  if (cachedToken && cachedToken.expiresAt > Date.now() + 10_000) {
    return cachedToken.value;
  }

  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": userAgent,
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new RedditFetchError(
      `Reddit token request failed (${res.status}). ${body.slice(0, 300)}`,
    );
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return cachedToken.value;
}

async function redditGet(path: string, attempt = 1): Promise<unknown> {
  const { userAgent } = env();
  const token = await getAccessToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}`, "User-Agent": userAgent! },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (res.status === 429 && attempt <= 3) {
    const resetSeconds = Number(res.headers.get("x-ratelimit-reset") ?? "5");
    await new Promise((r) => setTimeout(r, Math.min(resetSeconds, 10) * 1000));
    return redditGet(path, attempt + 1);
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new RedditFetchError(`Reddit API request failed (${res.status}). ${body.slice(0, 300)}`);
  }

  return res.json();
}

interface RedditThing<T> {
  kind: string;
  data: T;
}
interface RedditListing<T> {
  kind: "Listing";
  data: { children: RedditThing<T>[] };
}
interface RedditPostData {
  id: string;
  name: string;
  title: string;
  selftext: string;
  permalink: string;
  created_utc: number;
  author: string;
  /** Link-post target. Only used here to detect a direct image link; never downloaded. */
  url?: string;
}

/** True only for a direct image URL (not a gallery/video page), so we never misclassify a
 * generic link post as having a usable image. */
function isDirectImageUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    return IMAGE_EXTENSION.test(new URL(url).pathname);
  } catch {
    return false;
  }
}
interface RedditCommentData {
  id: string;
  name: string;
  body: string;
  permalink: string;
  created_utc: number;
  author: string;
  replies?: RedditListing<RedditCommentData> | "";
}

function flattenComments(listing: RedditListing<RedditCommentData> | "" | undefined): RedditCommentData[] {
  if (!listing || listing.kind !== "Listing") return [];
  const out: RedditCommentData[] = [];
  for (const child of listing.data.children) {
    if (child.kind !== "t1") continue; // skip "more" stubs and anything else
    const comment = child.data;
    if (comment.body && comment.body !== "[deleted]" && comment.body !== "[removed]") {
      out.push(comment);
    }
    out.push(...flattenComments(comment.replies));
  }
  return out;
}

/**
 * Real Reddit Data API adapter, mapped onto this app's "forum" source type (see
 * app/trust/page.tsx). Fetches one post plus its comment tree via the official OAuth API
 * and maps each into a RawImportReview tied to the product slug the operator supplied.
 * Never auto-matches a product by keyword. Dedup is handled downstream by the ingestion
 * engine, keyed on sourceProvider+externalReviewId (Reddit's own fullname, e.g. "t1_xyz"),
 * so re-running an import against the same post is safe and only picks up new comments.
 */
export const redditAdapter: SourceAdapter = {
  info: {
    id: "reddit",
    label: "Reddit",
    requirements:
      "Needs a Reddit app (script type) with REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, and a descriptive " +
      "REDDIT_USER_AGENT set in .env.local. Register at reddit.com/prefs/apps. Verify current Developer " +
      "Terms and Data API Terms at redditinc.com, especially for anything beyond personal/research use.",
  },
  isConfigured,
  async fetchRaw(input: unknown): Promise<RawImportReview[]> {
    if (!isConfigured()) throw new RedditNotConfiguredError();
    const { postUrl, productId } = RedditImportInputSchema.parse(input);
    const postId = extractRedditPostId(postUrl);
    // Defense in depth beyond the hostname check above: resolves the host and rejects any
    // address in a private, loopback, link-local, or cloud-metadata range before we do
    // anything else with operator input. We still only ever call Reddit's own API below,
    // never the submitted URL itself.
    try {
      await assertSafeUrl(postUrl, REDDIT_HOSTS);
    } catch (error) {
      if (error instanceof UnsafeUrlError) throw new RedditFetchError(error.message);
      throw error;
    }

    const raw = (await redditGet(`/comments/${postId}?limit=500&depth=10&raw_json=1`)) as [
      RedditListing<RedditPostData>,
      RedditListing<RedditCommentData>,
    ];
    const [postListing, commentListing] = raw;
    const post = postListing.data.children[0]?.data;
    if (!post) throw new RedditFetchError("That post could not be found or has been removed.");

    const rows: RawImportReview[] = [];

    if (post.selftext && post.selftext !== "[deleted]" && post.selftext !== "[removed]") {
      // A Reddit post's attached image is always a "customer" photo, never "official":
      // this is a forum, not a manufacturer or retailer, and we only ever store the
      // original URL, never download or re-host the image itself.
      const media = isDirectImageUrl(post.url)
        ? [{ url: post.url, kind: "customer" as const }]
        : undefined;
      rows.push({
        product: { slug: productId },
        text: post.selftext,
        sourceType: "forum",
        sourceName: `Reddit (u/${post.author})`,
        sourceUrl: `https://www.reddit.com${post.permalink}`,
        externalReviewId: post.name,
        disclosure: "none_stated",
        publishedAt: new Date(post.created_utc * 1000).toISOString(),
        media,
      });
    }

    const comments = flattenComments(commentListing).slice(0, MAX_COMMENTS);
    for (const comment of comments) {
      rows.push({
        product: { slug: productId },
        text: comment.body,
        sourceType: "forum",
        sourceName: `Reddit (u/${comment.author})`,
        sourceUrl: `https://www.reddit.com${comment.permalink}`,
        externalReviewId: comment.name,
        disclosure: "none_stated",
        publishedAt: new Date(comment.created_utc * 1000).toISOString(),
      });
    }

    return rows;
  },
};
