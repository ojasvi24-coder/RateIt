import type { Review } from "@/lib/types";

/**
 * Shows only real, customer-submitted review photos. Renders nothing when a product has
 * none, since no currently-wired source provides per-review photos yet; never backfilled
 * with a product's own catalog images, which are not customer photos.
 */
export function CustomerPhotoGallery({ reviews }: { reviews: Review[] }) {
  const photos = reviews.flatMap((review) =>
    review.media
      .filter((m) => m.kind === "customer_photo")
      .map((m) => ({ ...m, reviewId: review.id, sourceName: review.sourceName })),
  );

  if (photos.length === 0) return null;

  return (
    <section aria-labelledby="customer-photos-heading" className="flex flex-col gap-3">
      <h2 id="customer-photos-heading" className="text-2xl font-serif-heading">
        Customer photos
      </h2>
      <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {photos.map((photo) => (
          <li key={photo.id} className="flex flex-col gap-1">
            <a
              href={photo.sourceUrl ?? undefined}
              target={photo.sourceUrl ? "_blank" : undefined}
              rel={photo.sourceUrl ? "noopener noreferrer" : undefined}
              className="block overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt={`Customer photo from ${photo.sourceName}`} className="w-full h-32 object-cover" />
            </a>
            <span className="text-xs text-[var(--color-text-muted)]">
              {photo.attribution ?? photo.sourceName}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
