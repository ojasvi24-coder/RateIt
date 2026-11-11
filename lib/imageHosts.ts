/**
 * The exact (protocol, hostname) pairs next/image is allowed to optimize, shared between
 * next.config.ts and ProductPhoto's own pre-render check. next/image throws a hard,
 * page-crashing render error (not a catchable image-load error) for any src whose
 * protocol+host is not an exact match here, and real imported image URLs are not all
 * https: some retailer CDNs in these datasets (eBay, Fry's, a handful of Best Buy rows)
 * serve over plain http. Rather than widen next.config.ts to allow http broadly, each
 * real combination actually seen in the data is listed explicitly, and ProductPhoto checks
 * against this same list before ever handing a URL to next/image, so a future row with yet
 * another host or protocol degrades to the placeholder illustration instead of crashing
 * the page it renders on.
 */
export const ALLOWED_IMAGE_HOSTS: { protocol: "https" | "http"; hostname: string }[] = [
  { protocol: "https", hostname: "m.media-amazon.com" },
  { protocol: "https", hostname: "images-na.ssl-images-amazon.com" },
  { protocol: "https", hostname: "i5.walmartimages.com" },
  { protocol: "https", hostname: "pisces.bbystatic.com" },
  { protocol: "http", hostname: "pisces.bbystatic.com" },
  { protocol: "https", hostname: "static.bhphoto.com" },
  { protocol: "http", hostname: "images.frys.com" },
  { protocol: "https", hostname: "i.ebayimg.com" },
  { protocol: "http", hostname: "i.ebayimg.com" },
];

export function isAllowedImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const protocol = parsed.protocol.replace(":", "");
    return ALLOWED_IMAGE_HOSTS.some((h) => h.protocol === protocol && h.hostname === parsed.hostname);
  } catch {
    return false;
  }
}
