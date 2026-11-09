import type { AggregateRating } from "@/lib/types";

interface RatableReview {
  rating?: number | null;
  ratingScale?: number | null;
}

/**
 * Aggregates a rating from this app's own stored reviews only, never from a number a
 * source displays on its own page. Each rating is normalized to a /5 scale using its own
 * ratingScale before averaging, so a 9/10 review and a 4.5/5 review are not blended as if
 * they were on the same scale. Reviews with no rating at all are counted in totalReviews
 * but excluded from the average and from sampleSize, so a thin sample is visible rather
 * than hidden behind a confident-looking number.
 */
export function computeAggregateRating(reviews: RatableReview[]): AggregateRating {
  const rated = reviews.filter((r): r is { rating: number; ratingScale: number } => {
    return typeof r.rating === "number" && typeof r.ratingScale === "number" && r.ratingScale > 0;
  });

  if (rated.length === 0) {
    return { average: null, sampleSize: 0, totalReviews: reviews.length };
  }

  const normalizedSum = rated.reduce((sum, r) => sum + (r.rating / r.ratingScale) * 5, 0);
  const average = Math.round((normalizedSum / rated.length) * 10) / 10;

  return { average, sampleSize: rated.length, totalReviews: reviews.length };
}
