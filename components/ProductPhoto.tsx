"use client";

import { useState } from "react";
import Image from "next/image";
import type { CategoryId, ProductImage } from "@/lib/types";
import { isAllowedImageUrl } from "@/lib/imageHosts";
import { ProductIllustration } from "./illustrations/ProductIllustration";

/**
 * Many real img_link URLs in the imported Amazon dataset (older WEBP-derivative CDN
 * paths) 404/400 when fetched directly; rather than show a broken-image icon, fall back
 * to the same generic SVG illustration used for fictional products with no photo.
 */
export function ProductPhoto({
  photo,
  category,
  name,
  className,
  px = 160,
  contain = false,
}: {
  photo: ProductImage | undefined;
  category: CategoryId;
  name: string;
  className: string;
  /** Rendered size in CSS pixels, so large cards request a sharp enough image. */
  px?: number;
  /** Fit the whole photo on a tinted card (white backdrop blended away) instead of cropping it. */
  contain?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  // next/image throws a hard render error (not a catchable load error) for a src whose
  // protocol+host is not in next.config.ts's remotePatterns, which a handful of real rows
  // in these datasets hit (http:// instead of https:// for the same otherwise-allowed
  // host). Checked up front so one such row degrades to the placeholder instead of
  // crashing the whole page it renders on.
  if (!photo || failed || !isAllowedImageUrl(photo.url)) {
    return <ProductIllustration category={category} className={className} />;
  }

  return (
    <Image
      src={photo.url}
      alt={name}
      width={px}
      height={px}
      className={`${className} ${contain ? "object-contain mix-blend-multiply" : "object-cover bg-[var(--color-bg-sunken)]"}`}
      onError={() => setFailed(true)}
    />
  );
}
