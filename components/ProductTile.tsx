import type { ReactNode } from "react";
import Link from "next/link";
import { PriceBlock } from "@/components/PriceBlock";
import { shortProductName } from "@/lib/productDisplayName";
import { ProductPhoto } from "@/components/ProductPhoto";
import { StarRating } from "@/components/StarRating";
import type { AggregateRating, Product } from "@/lib/types";

/**
 * A marketplace-style product tile: photo on white, brand, a two-line title (the full title is on
 * hover and on the product page), star rating with review count, and price. Buttons go in
 * `children`, pinned to the bottom so tiles in a grid line up.
 */
export function ProductTile({
  product,
  rating,
  selected = false,
  strengths = [],
  children,
}: {
  product: Product;
  rating?: AggregateRating;
  selected?: boolean;
  /** Topics this product's reviews cover best, for a "Strong on" line. */
  strengths?: string[];
  children?: ReactNode;
}) {
  return (
    <article
      className={`card flex h-full flex-col gap-2 p-3 rounded-[26px] ${selected ? "ring-2 ring-[var(--color-ink)] ring-offset-2 ring-offset-[var(--color-bg)]" : ""}`}
      data-testid="product-tile"
    >
      <div className="flex aspect-square items-center justify-center overflow-hidden rounded-[20px] bg-white product-frame p-2">
        <ProductPhoto
          photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
          category={product.category}
          name={product.name}
          className="h-full w-full"
          contain
          px={320}
        />
      </div>
      <p className="truncate font-mono text-[11px] uppercase tracking-[.06em] text-[var(--color-text-muted)]">{product.brand}</p>
      <Link
        href={`/products/${product.id}`}
        title={product.name}
        className="line-clamp-2 text-[15px] font-medium leading-snug text-[var(--color-text)] hover:underline"
      >
        {shortProductName(product.name)}
      </Link>
      <StarRating value={rating?.average} count={rating?.totalReviews} />
      {strengths.length > 0 && (
        <p className="text-[11px] leading-snug text-[var(--color-text-muted)]">
          <span className="font-semibold text-[var(--color-text)]">Reviews cover</span> {strengths.join(", ").toLowerCase()}
        </p>
      )}
      <PriceBlock product={product} />
      {children && <div className="mt-auto flex flex-col gap-2 pt-1">{children}</div>}
    </article>
  );
}
