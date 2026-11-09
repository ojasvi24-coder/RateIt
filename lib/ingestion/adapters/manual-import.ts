import { z } from "zod";
import type { RawImportReview, SourceAdapter } from "@/lib/ingestion/types";

const ImportRowSchema = z.object({
  product: z.object({
    identifier: z.object({ type: z.string(), value: z.string() }).optional(),
    slug: z.string().optional(),
    create: z
      .object({
        name: z.string(),
        brand: z.string(),
        category: z.enum(["headphones", "running_shoes"]),
        summary: z.string(),
        priceText: z.string().optional(),
        identifiers: z.array(z.object({ type: z.string(), value: z.string() })).optional(),
      })
      .optional(),
  }),
  text: z.string().min(1),
  rating: z.number().min(0).max(10).optional(),
  ratingScale: z.number().positive().optional(),
  sourceType: z.enum(["marketplace", "forum", "video", "creator"]).optional(),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url().optional(),
  externalReviewId: z.string().optional(),
  disclosure: z.enum(["none_stated", "sponsored", "incentivized", "affiliate"]).optional(),
  reviewerContextTags: z.array(z.string()).optional(),
  publishedAt: z.string().optional(),
  attributeMentions: z
    .array(
      z.object({
        attribute: z.string(),
        polarity: z.enum(["positive", "negative", "mixed"]),
        note: z.string(),
      }),
    )
    .optional(),
});

export const ImportPayloadSchema = z.array(ImportRowSchema).min(1).max(500);

/**
 * The one review source this app can actually reach without third-party API
 * credentials: data the site operator pastes or uploads directly (CSV exported from a
 * spreadsheet, or a JSON array matching this schema). This is a real, working ingestion
 * path end to end: validate, dedupe, match or create the product, persist.
 */
export const manualImportAdapter: SourceAdapter = {
  info: {
    id: "manual_import",
    label: "Manual import (paste or upload)",
    requirements: "None. Paste JSON matching the documented schema at /admin/import.",
  },
  isConfigured() {
    return true;
  },
  async fetchRaw(input: unknown): Promise<RawImportReview[]> {
    const parsed = ImportPayloadSchema.parse(input);
    return parsed;
  },
};
