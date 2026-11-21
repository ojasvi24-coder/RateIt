"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useSavedItems } from "@/lib/savedItems";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import type { AggregateRating, Product } from "@/lib/types";
import { ProductTile } from "@/components/ProductTile";
import { ShopButton } from "@/components/ShopButton";
import { ReportLinkButton } from "@/components/ReportLinkButton";
import { amazonSearchTerm } from "@/lib/productDisplayName";
import { SaveButton } from "@/components/SaveButton";
import { EmptyState } from "@/components/EmptyState";

const MAX_COMPARE = 3;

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
    // One request for the whole list, not one per saved product.
    startTransition(async () => {
      const res = await fetch(`/api/products/by-ids?ids=${encodeURIComponent(savedIds.join(","))}`)
        .then((r) => (r.ok ? r.json() : { products: [] }))
        .catch(() => ({ products: [] }));
      if (cancelled) return;
      setItems((res as { products: { product: Product; rating: AggregateRating }[] }).products);
    });
    return () => {
      cancelled = true;
    };
  }, [savedIds]);

  const groups = useMemo(() => {
    const byCategory = new Map<string, { product: Product; rating: AggregateRating }[]>();
    for (const item of items) {
      const list = byCategory.get(item.product.category);
      if (list) list.push(item);
      else byCategory.set(item.product.category, [item]);
    }
    return [...byCategory.entries()];
  }, [items]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-4xl font-serif-heading">Saved</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--color-text-muted)]">
          Your saved products, kept in this browser only. They do not follow you to another device, and nothing here needs an account.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-[var(--color-text-muted)]">Loading...</p>
      ) : items.length === 0 ? (
        <EmptyState title="Nothing saved yet" body="Use the Save button on a product card or product page to add it here." />
      ) : (
        groups.map(([category, list]) => {
          const label = isKnownCategory(category) ? getCategoryConfig(category).label : category;
          const compareIds = list.slice(0, MAX_COMPARE).map((row) => row.product.id);
          return (
            <section key={category} aria-labelledby={`saved-${category}`} className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={`saved-${category}`} className="text-2xl font-serif-heading">
                  {label} <span className="text-base font-sans font-medium text-[var(--color-text-muted)]">{list.length}</span>
                </h2>
                {list.length >= 2 ? (
                  <Link
                    href={`/compare?category=${category}&ids=${compareIds.map(encodeURIComponent).join(",")}`}
                    className="btn-pop min-h-11 bg-[var(--color-lime)] px-4 py-2 text-sm text-[var(--color-ink)]"
                  >
                    Compare {compareIds.length}
                    {list.length > MAX_COMPARE ? ` of ${list.length}` : ""} saved
                  </Link>
                ) : (
                  <span className="text-xs text-[var(--color-text-muted)]">Save one more in this category to compare.</span>
                )}
              </div>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {list.map(({ product, rating }) => (
                  <li key={product.id}>
                    <ProductTile product={product} rating={rating}>
                      <ShopButton productId={product.id} className="w-full justify-center" />
                      <ReportLinkButton productId={product.id} searchTerm={amazonSearchTerm(product.brand, product.name)} />
                      <SaveButton productId={product.id} />
                    </ProductTile>
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}
