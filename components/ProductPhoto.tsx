"use client";

import { useState } from "react";
import Image from "next/image";
import type { CategoryId, ProductImage } from "@/lib/types";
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
}: {
  photo: ProductImage | undefined;
  category: CategoryId;
  name: string;
  className: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!photo || failed) {
    return <ProductIllustration category={category} className={className} />;
  }

  return (
    <Image
      src={photo.url}
      alt={name}
      width={160}
      height={160}
      className={`${className} object-cover bg-[var(--color-bg-sunken)]`}
      onError={() => setFailed(true)}
    />
  );
}
