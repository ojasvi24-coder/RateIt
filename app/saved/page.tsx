"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useSavedItems } from "@/lib/savedItems";
import type { AggregateRating, Product } from "@/lib/types";
import { formatPrice } from "@/lib/formatPrice";
import { shortProductName } from "@/lib/productDisplayName";
import { ProductPhoto } from "@/components/ProductPhoto";
import { SaveButton } from "@/components/SaveButton";
import { EmptyState } from "@/components/EmptyState";

export default function SavedPage() {
  const { savedIds } = useSavedItems();
  const [items, setItems] = useState<{ product: Product; rating: AggregateRating }[]>([]);
  const [loading, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    if (savedIds.length === 0) {
      startTransition(() => setItems([]));
      return;
    }
    startTransition(async () => {
      const results = await Promise.all(
        savedIds.map((id) =>
          fetch(`/api/products/${id}`)
            .then((res) => (res.ok ? res.json() : null))
            .catch(() => null),
        ),
      );
      if (cancelled) return;
      setItems(results.filter((r): r is { product: Product; rating: AggregateRating } => Boolean(r)));
    });
    return () => {
      cancelled = true;
    };
  }, [savedIds]);

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-serif-heading">Saved</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          Saved in this browser only. There is no account system yet, so this list does
          not follow you to another device.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-[var(--color-text-muted)]">Loading...</p>
      ) : items.length === 0 ? (
        <EmptyState
          title="Nothing saved yet"
          body="Use the Save button on a product card or product page to add it here."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map(({ product, rating }) => (
            <li
              key={product.id}
              className="rounded-lg border border-[var(--color-border)] p-4 flex items-center gap-4"
            >
              <ProductPhoto
                photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                category={product.category}
                name={product.name}
                className="w-14 h-14 shrink-0"
              />
              <div className="flex-1">
                <Link
                  href={`/products/${product.id}`}
                  className="font-serif-heading text-lg underline"
                  title={product.name}
                >
                  {shortProductName(product.name)}
                </Link>
                <p className="text-sm text-[var(--color-text-muted)]">
                  {product.brand}
                  {` · ${formatPrice(product)}`}
                  {rating.average !== null ? ` · ${rating.average}/5` : ""}
                </p>
              </div>
              <SaveButton productId={product.id} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
