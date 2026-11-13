import { ALLOWED_IMAGE_HOSTS, isAllowedImageUrl } from "@/lib/imageHosts";

/**
 * What counts as a "working, non-placeholder image of that product". Two layers:
 *  - Static rules here (kind, URL shape, allowed host, known placeholder filenames), which
 *    the shared eligibility filter can express as a database query.
 *  - A network check (scripts/check-product-images.ts) that sets ProductImage.broken when a
 *    URL does not actually return an image. The filter excludes broken images.
 */

const PLACEHOLDER_URL =
  /(placeholder|no[-_]?image|no[-_]?img|image[-_]?not[-_]?available|default[-_]?image|transparent-pixel|grey-pixel|gray-pixel|spacer\.gif|blank\.(gif|png)|coming[-_]?soon)/i;

export function looksLikePlaceholderUrl(url: string): boolean {
  return PLACEHOLDER_URL.test(url);
}

export interface ImageLike {
  url: string;
  kind: string;
  broken?: boolean;
}

export function isUsableImage(image: ImageLike): boolean {
  if (image.kind === "placeholder") return false;
  if (image.broken) return false;
  if (!/^https?:\/\//i.test(image.url)) return false;
  if (!isAllowedImageUrl(image.url)) return false;
  return !looksLikePlaceholderUrl(image.url);
}

/** The static part of isUsableImage, as a Prisma ProductImage filter. */
export function usableImageWhere() {
  return {
    kind: { not: "placeholder" },
    broken: false,
    OR: ALLOWED_IMAGE_HOSTS.map((h) => ({ url: { startsWith: `${h.protocol}://${h.hostname}/` } })),
  };
}
