/**
 * Cache headers for read-only catalog list endpoints. The browser keeps a response for a minute
 * and Vercel's CDN for five, serving a stale copy for ten more while it refreshes, so a
 * navigation bar that asks for the category list on every page, or a /find visit, reaches the
 * database once per few minutes instead of once per request. The catalog only changes when an
 * import runs, so a few minutes of staleness is fine.
 */
export const CATALOG_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
};
