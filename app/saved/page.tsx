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
import { Glow, StarBlob } from "@/components/design/Glow";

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
    <div className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1100px] overflow-hidden">
        <StarBlob name="orange-violet" className="-right-[140px] top-[120px] w-[640px] h-[640px]" style={{ transform: "rotate(-8deg)", opacity: 0.4 }} />
        <Glow color="violet" className="-left-40 top-[420px] w-[520px] h-[520px]" />
      </div>
    <div className="relative max-w-[1280px] mx-auto px-4 sm:px-8 pt-6 sm:pt-8 pb-16 sm:pb-20 flex flex-col gap-6">
      <div className="flex flex-col gap-3.5 max-w-[720px]">
        <span className="mono">Your list</span>
        <h1 className="m-0 text-[clamp(38px,4vw,54px)] font-extralight leading-[1.02] tracking-[-0.025em]">Saved</h1>
        <p className="m-0 text-base leading-[1.6] text-[var(--color-text-muted)]">
          Your saved products, kept in this browser only. They do not follow you to another device, and nothing here needs an account.
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-[var(--color-text-muted)]" role="status">Loading...</p>
      ) : items.length === 0 ? (
        <section
          aria-label="Saved products"
          className="glass rounded-[32px] border-dashed! border-[rgba(30,26,34,.18)]! bg-white/40 min-h-[260px] px-6 py-10 sm:px-8 flex flex-col items-center justify-center gap-4 text-center"
        >
          <span className="relative w-[72px] h-[72px] inline-flex items-center justify-center">
            <svg width="56" height="56" viewBox="0 0 48 48" fill="none" stroke="#7C4DFF" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
              <path d="M24 6l16 8v20l-16 8-16-8V14z" fill="rgba(192,174,255,.35)" />
              <path d="M8 14l16 8 16-8M24 22v20" />
            </svg>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/star-orange-violet.webp" alt="" className="absolute -right-3 -top-3.5 w-10 h-10 -rotate-[10deg]" />
          </span>
          <h2 className="m-0 text-[28px] font-light leading-[1.15]">Nothing saved yet</h2>
          <p className="m-0 max-w-[440px] text-[15px] leading-[1.6] text-[var(--color-text-muted)]">Use the Save button on a product card or product page to add it here.</p>
          <div className="flex flex-wrap gap-2.5 justify-center mt-2">
            <Link href="/find" className="btn-dark h-12 px-6 text-sm hover:text-[var(--color-bg)]">
              Ask RateIt
            </Link>
            <Link href="/find?view=category" className="btn-ghost h-12 px-[22px] text-sm font-normal">
              Browse by category
            </Link>
          </div>
        </section>
      ) : (
        groups.map(([category, list]) => {
          const label = isKnownCategory(category) ? getCategoryConfig(category).label : category;
          const compareIds = list.slice(0, MAX_COMPARE).map((row) => row.product.id);
          return (
            <section key={category} aria-labelledby={`saved-${category}`} className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={`saved-${category}`} className="m-0 text-[28px] font-light">
                  {label} <span className="text-base font-sans font-medium text-[var(--color-text-muted)]">{list.length}</span>
                </h2>
                {list.length >= 2 ? (
                  <Link
                    href={`/compare?category=${category}&ids=${compareIds.map(encodeURIComponent).join(",")}`}
                    className="btn-dark min-h-11 px-5 text-sm hover:text-[var(--color-bg)]"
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
    </div>
  );
}
