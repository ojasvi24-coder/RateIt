import type { RawImportReview, SourceAdapter } from "@/lib/ingestion/types";

class NotConfiguredError extends Error {
  constructor(provider: string, requirements: string) {
    super(`${provider} adapter is not configured. ${requirements}`);
    this.name = "NotConfiguredError";
  }
}

/**
 * Amazon product reviews. As of this writing, Amazon's Product Advertising API 5.0 is
 * being deprecated (Amazon's own notices point to an April 30, 2026 cutover) in favor of
 * a successor "Creators API" that, per Amazon's affiliate help pages and third-party
 * reporting (not independently confirmed against Amazon's current terms), requires an
 * approved Associates account with a recent qualifying-sales threshold. Review content
 * itself is not a general-purpose feed: access is scoped to supporting affiliate links
 * for accounts that already qualify. This adapter is a stub: it reports what is missing
 * rather than fetching or fabricating anything.
 */
export const amazonAdapter: SourceAdapter = {
  info: {
    id: "amazon",
    label: "Amazon",
    requirements:
      "Needs an approved Amazon Associates account meeting Amazon's current qualifying-sales threshold, " +
      "plus Creators API / PA-API credentials issued to that account. Verify the current threshold and " +
      "program terms at affiliate-program.amazon.com before connecting; PA-API 5.0 itself is being " +
      "deprecated in 2026.",
  },
  isConfigured() {
    return false;
  },
  async fetchRaw(): Promise<RawImportReview[]> {
    throw new NotConfiguredError(this.info.label, this.info.requirements);
  },
};

/**
 * Google. Google's Places API only returns short-form reviews for a physical business
 * location (capped at 5, no sort or date filter), not reviews of a specific product. The
 * project's own rule (see CLAUDE.md and this file's caller) already forbids treating
 * those as product reviews. A real product-review source from Google would need the
 * Shopping Content API's product data plus a separately licensed review feed, which also
 * needs Google Cloud credentials this app does not have. This adapter is a stub.
 */
export const googleAdapter: SourceAdapter = {
  info: {
    id: "google",
    label: "Google",
    requirements:
      "Google Places API returns location reviews only, not product reviews, so it cannot back this " +
      "feature even with credentials. A real integration needs Google Cloud API credentials for the " +
      "Shopping Content API (product data) plus a separately licensed source of product review text, " +
      "neither of which is set up.",
  },
  isConfigured() {
    return false;
  },
  async fetchRaw(): Promise<RawImportReview[]> {
    throw new NotConfiguredError(this.info.label, this.info.requirements);
  },
};

// Reddit is no longer a stub: see lib/ingestion/adapters/reddit.ts for a real, working
// OAuth2 adapter against Reddit's official Data API, reported separately in /admin.

export const STUB_ADAPTERS = [amazonAdapter, googleAdapter];
