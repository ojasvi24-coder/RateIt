"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import { useCompareSelection } from "@/lib/compareSelection";
import { useSavedItems } from "@/lib/savedItems";
import { shortProductName } from "@/lib/productDisplayName";
import { suggestedPriorities, weakPriorities, type CoverageRow } from "@/lib/compareCoverage";
import type { AggregateRating, CategoryId, Insight, Product, PriorityKey } from "@/lib/types";
import type { PopulatedCategory } from "@/lib/catalogStats";
import type { ComparisonAvailability } from "@/lib/catalog/comparison";
import { PriorityChips } from "@/components/PriorityChips";
import { ProductTile } from "@/components/ProductTile";
import { CompareTable } from "@/components/CompareTable";
import { AskPanel } from "@/components/AskPanel";

const MAX_PRIORITIES = 3;
const SEARCH_RESULTS_LIMIT = 12;

type PickerTab = "search" | "saved";

export function CompareView({
  initialCategory,
  initialIds,
  initialPriorities,
  prioritiesFromLink = false,
}: {
  initialCategory: CategoryId;
  initialIds: string[];
  initialPriorities: PriorityKey[];
  /** True when the link named the priorities, so they are the shopper's choice and are never replaced. */
  prioritiesFromLink?: boolean;
}) {
  const { ids: selectedIds, toggle, clear, isSelected, max } = useCompareSelection();
  const { savedIds } = useSavedItems();
  const [populatedCategories, setPopulatedCategories] = useState<PopulatedCategory[]>([]);
  const [category, setCategory] = useState<CategoryId>(initialCategory);
  const [categoryProducts, setCategoryProducts] = useState<{ product: Product; rating: AggregateRating; strengths?: string[] }[]>([]);
  const [priorities, setPriorities] = useState<PriorityKey[]>(initialPriorities);
  // Until the shopper chooses priorities, the page may swap in the ones the chosen products have
  // the most reviews for. Once they touch the chips (or the link named priorities) it never does.
  const prioritiesTouched = useRef(prioritiesFromLink);
  const prioritiesNow = useRef(initialPriorities);
  const [autoPicked, setAutoPicked] = useState(false);
  useEffect(() => {
    prioritiesNow.current = priorities;
  }, [priorities]);
  const [searchQuery, setSearchQuery] = useState("");
  const [insights, setInsights] = useState<Record<string, Insight> | null>(null);
  const [isLoading, startTransition] = useTransition();
  // Selected products that can no longer be compared (a stale link or a stored selection),
  // identified by name so the shopper can swap them for another product.
  const [staleItems, setStaleItems] = useState<ComparisonAvailability[]>([]);
  const [seededFromLink, setSeededFromLink] = useState(false);
  const [tab, setTab] = useState<PickerTab>("search");
  // Saved products that live in other categories, found with one small lookup when the Saved tab
  // is open. Keyed by the ids it was fetched for, so a stale answer is never shown.
  // How many reviews mention each priority, per product, for the products being compared. From the
  // in-memory category index, so it costs no database read once warm. Keyed by what it was fetched
  // for, so an old answer is never shown for a different selection.
  const [coverageState, setCoverageState] = useState<{ key: string; rows: CoverageRow[] } | null>(null);
  const [savedElsewhere, setSavedElsewhere] = useState<{ key: string; items: ComparisonAvailability[] } | null>(null);

  const categoryConfig = getCategoryConfig(category);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/categories")
      .then((res) => res.json())
      .then((data: { categories: PopulatedCategory[] }) => {
        if (!cancelled) setPopulatedCategories(data.categories);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/products?category=${category}`)
      .then((res) => res.json())
      .then((data: { products: { product: Product; rating: AggregateRating; strengths?: string[] }[] }) => {
        if (cancelled) return;
        setCategoryProducts(data.products);
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  useEffect(() => {
    if (categoryProducts.length === 0 || selectedIds.length === 0) {
      startTransition(() => setStaleItems([]));
      return;
    }
    const unknown = selectedIds.filter((id) => !categoryProducts.some((row) => row.product.id === id));
    if (unknown.length === 0) {
      startTransition(() => setStaleItems([]));
      return;
    }
    let cancelled = false;
    fetch(`/api/compare/check?ids=${encodeURIComponent(unknown.join(","))}`)
      .then((res) => res.json())
      .then((data: { items: ComparisonAvailability[] }) => {
        if (cancelled) return;
        // Only items that are really unavailable; an available product from another
        // category is simply not part of this category's comparison.
        setStaleItems(data.items.filter((item) => !item.comparable && (item.category === null || item.category === category || item.block === "not_found")));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [categoryProducts, selectedIds, category]);

  // A link into /compare (for example CompareTray's "Compare now", or a product page's
  // "Open in compare") can carry an explicit set of ids. Seed the shared selection with
  // them exactly once on load, rather than fighting the shared hook's own state on every
  // render; after that, the shared selection (editable from search, product pages, or the
  // picker below) is the single source of truth.
  useEffect(() => {
    if (seededFromLink || initialIds.length === 0) return;
    startTransition(() => {
      setSeededFromLink(true);
      // The link is an explicit set of products, so it replaces whatever was stored. Adding
      // to a stored selection (capped at `max`) silently dropped linked products.
      clear();
      for (const id of initialIds.slice(0, max)) toggle(id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seededFromLink, initialIds]);

  const changeCategory = (next: CategoryId) => {
    setCategory(next);
    clear();
    prioritiesTouched.current = false;
    setAutoPicked(false);
    setPriorities(getCategoryConfig(next).priorities.slice(0, 3).map((p) => p.key));
    setSearchQuery("");
  };

  const togglePriority = (key: PriorityKey) => {
    prioritiesTouched.current = true;
    setAutoPicked(false);
    setPriorities((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= MAX_PRIORITIES) return prev;
      return [...prev, key];
    });
  };

  // Ids from the shared cross-page selection that actually belong to the current
  // category's product list. A shared selection made while browsing a different category
  // is never shown here as if it still applied; it is simply not rendered rather than
  // erroring, since comparison only makes sense within one category's vocabulary.
  const validSelectedIds = selectedIds.filter((id) => categoryProducts.some((row) => row.product.id === id));
  const compareProducts = validSelectedIds
    .map((id) => categoryProducts.find((row) => row.product.id === id)?.product)
    .filter((p): p is Product => Boolean(p));
  const canCompare = validSelectedIds.length >= 2;

  useEffect(() => {
    if (!canCompare) {
      startTransition(() => setInsights(null));
      return;
    }
    let cancelled = false;
    startTransition(async () => {
      const res = await fetch("/api/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: validSelectedIds, priorities }),
      });
      const data = (await res.json()) as { results: { productId: string; insight: Insight }[] };
      if (cancelled) return;
      const map: Record<string, Insight> = {};
      for (const row of data.results) map[row.productId] = row.insight;
      setInsights(map);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validSelectedIds.join(","), priorities.join(","), canCompare]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pool = q ? categoryProducts.filter(({ product }) => `${product.brand} ${product.name}`.toLowerCase().includes(q)) : categoryProducts;
    return pool.slice(0, SEARCH_RESULTS_LIMIT);
  }, [categoryProducts, searchQuery]);

  const savedHere = categoryProducts.filter((row) => savedIds.includes(row.product.id));
  const savedOtherIds = categoryProducts.length > 0 ? savedIds.filter((id) => !categoryProducts.some((row) => row.product.id === id)) : [];
  const savedOtherKey = savedOtherIds.join(",");

  useEffect(() => {
    if (tab !== "saved" || savedOtherKey === "") return;
    let cancelled = false;
    fetch(`/api/compare/check?ids=${encodeURIComponent(savedOtherKey)}`)
      .then((res) => res.json())
      .then((data: { items: ComparisonAvailability[] }) => {
        if (!cancelled) setSavedElsewhere({ key: savedOtherKey, items: data.items });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tab, savedOtherKey]);

  const otherCategorySaved = (savedElsewhere && savedElsewhere.key === savedOtherKey ? savedElsewhere.items : []).filter(
    (item) => item.comparable && item.category !== null && item.category !== category && isKnownCategory(item.category),
  );

  const coverageKey = `${category}|${validSelectedIds.join(",")}`;
  useEffect(() => {
    if (!canCompare) return;
    let cancelled = false;
    fetch(`/api/ask/topics?category=${encodeURIComponent(category)}&slugs=${encodeURIComponent(validSelectedIds.join(","))}`)
      .then((res) => res.json())
      .then((data: { coverage?: CoverageRow[] }) => {
        if (cancelled) return;
        const rows = data.coverage ?? [];
        setCoverageState({ key: coverageKey, rows });
        // Default priorities that these products have too few reviews for are replaced with the
        // ones they do have enough reviews for, so the table opens with real verdicts.
        if (!prioritiesTouched.current) {
          const picks = suggestedPriorities(rows, validSelectedIds);
          if (picks.length > 0 && weakPriorities(rows, prioritiesNow.current, validSelectedIds).length > 0) {
            setPriorities(picks.map((p) => p.key).slice(0, MAX_PRIORITIES));
            setAutoPicked(true);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // validSelectedIds is covered by coverageKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverageKey, canCompare]);
  const coverage = coverageState && coverageState.key === coverageKey ? coverageState.rows : [];
  const weak = weakPriorities(coverage, priorities, validSelectedIds);
  const suggestions = suggestedPriorities(coverage, validSelectedIds).filter((s) => !priorities.includes(s.key));
  const nameOf = (id: string) => {
    const product = compareProducts.find((p) => p.id === id);
    return product ? shortProductName(product.name) : id;
  };

  const pickerRows = tab === "saved" ? savedHere : searchResults;
  const priorityLabels = Object.fromEntries(categoryConfig.priorities.map((def) => [def.key, def.label]));
  const ratings = Object.fromEntries(categoryProducts.map((row) => [row.product.id, row.rating]));
  const strengthsOf = Object.fromEntries(categoryProducts.map((row) => [row.product.id, row.strengths ?? []]));

  const tileAction = (product: Product) => {
    const selected = isSelected(product.id);
    const disabled = !selected && selectedIds.length >= max;
    return (
      <button
        type="button"
        onClick={() => toggle(product.id)}
        disabled={disabled}
        aria-pressed={selected}
        className={`btn-pop min-h-11 px-3 py-2 text-sm disabled:opacity-50 ${
          selected ? "bg-[var(--color-ink)] text-[var(--color-bg)]" : "bg-[var(--color-bg-raised)] text-[var(--color-text)]"
        }`}
      >
        {selected ? "Added: remove" : disabled ? "Comparison full" : "Add to compare"}
      </button>
    );
  };

  return (
    <div className="relative">
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1500px] overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/star-violet-blue.webp" alt="" className="absolute -right-40 -top-[100px] w-[620px] h-[620px] opacity-50 rotate-12" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/star-orange-violet.webp" alt="" className="absolute left-[14%] top-[340px] w-[760px] h-[760px] opacity-[.4] -rotate-[8deg]" />
    </div>
    <div className="relative max-w-[1240px] mx-auto px-4 sm:px-8 pt-4 sm:pt-6 pb-20 flex flex-col gap-8">
      <div className="flex flex-col gap-4 max-w-[760px]">
        <span className="mono">Compare</span>
        <h1 className="m-0 text-[clamp(34px,3.6vw,50px)] font-extralight leading-[1.04] tracking-[-0.025em]">Compare products</h1>
        <p className="m-0 text-base leading-[1.6] text-[var(--color-text-muted)]">
          Put up to {max} products side by side: photos, prices, ratings, specs, and how each product&apos;s reviews fit what you care about.
        </p>
        <ol className="flex flex-wrap gap-2 text-xs font-semibold text-[var(--color-text)]">
          {["Pick a category", "Add products", "Choose priorities", "Read the verdict"].map((step, i) => (
            <li key={step} className="glass inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-normal">
              <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-ink)] text-[var(--color-bg)] font-mono text-[11px]">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </div>

      {populatedCategories.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">Category</h2>
          <ul className="flex flex-wrap gap-2" aria-label="Category">
            {populatedCategories.map((cfg) => (
              <li key={cfg.category}>
                <button
                  type="button"
                  aria-pressed={category === cfg.category}
                  onClick={() => changeCategory(cfg.category)}
                  className={`chip min-h-11 px-[18px] ${category === cfg.category ? "bg-[var(--color-ink)]! text-[var(--color-bg)]! border-[var(--color-ink)]!" : ""}`}
                >
                  {cfg.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {staleItems.length > 0 && (
        <div role="alert" className="rounded-[var(--radius-card)] glass border-[rgba(160,140,250,.45)] p-4 flex flex-col gap-2">
          <p className="text-sm font-medium text-[var(--color-text)]">
            {staleItems.length === 1 ? "One product in this comparison is unavailable." : "Some products in this comparison are unavailable."}
          </p>
          <ul className="flex flex-col gap-2">
            {staleItems.map((item) => (
              <li key={item.id} className="text-sm text-[var(--color-text)] flex flex-wrap items-center gap-2">
                <span>
                  <strong>{item.name ? shortProductName(item.name) : "A product from an older link"}</strong>: {item.message}
                </span>
                <button
                  type="button"
                  onClick={() => toggle(item.id)}
                  className="btn-pop bg-[var(--color-bg-raised)] px-3 py-1 text-xs"
                  aria-label={`Remove ${item.name ?? "unavailable product"} from comparison`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--color-text-muted)]">Search below to pick a replacement.</p>
        </div>
      )}

      <section aria-labelledby="tray-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="tray-heading" className="text-[28px] font-light">
            Your comparison{" "}
            <span className="text-base font-sans font-medium text-[var(--color-text-muted)]">
              {validSelectedIds.length} of {max}
            </span>
          </h2>
          {validSelectedIds.length > 0 && (
            <button type="button" onClick={clear} className="text-sm font-semibold text-[var(--color-primary-dark)] underline">
              Clear all
            </button>
          )}
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Products in your comparison">
          {Array.from({ length: max }, (_, slot) => {
            const product = compareProducts[slot];
            return (
              <li key={product?.id ?? `empty-${slot}`}>
                {product ? (
                  <ProductTile product={product} rating={ratings[product.id]} strengths={strengthsOf[product.id]} selected>
                    <button
                      type="button"
                      onClick={() => toggle(product.id)}
                      aria-label={`Remove ${product.name} from comparison`}
                      className="btn-pop min-h-11 bg-[var(--color-bg-raised)] px-3 py-2 text-sm text-[var(--color-text)]"
                    >
                      Remove
                    </button>
                  </ProductTile>
                ) : (
                  <a
                    href="#compare-picker"
                    className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] p-4 text-center text-sm font-semibold text-[var(--color-text-muted)] hover:border-[var(--color-line)] hover:text-[var(--color-primary-dark)]"
                  >
                    <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-current text-2xl leading-none">
                      +
                    </span>
                    {slot < 2 ? "Add a product" : "Add a third (optional)"}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section id="compare-picker" aria-labelledby="picker-heading" className="flex scroll-mt-28 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="picker-heading" className="text-[28px] font-light">
            Find products
          </h2>
          <div role="tablist" aria-label="Where to pick from" className="inline-flex rounded-full border border-[var(--color-line)] bg-[var(--color-bg-raised)] p-1">
            {(
              [
                ["search", `Browse ${categoryConfig.label.toLowerCase()}`],
                ["saved", `Saved (${savedIds.length})`],
              ] as const
            ).map(([key, text]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`min-h-9 rounded-full px-4 py-1.5 text-sm font-semibold ${
                  tab === key ? "bg-[var(--color-ink)] text-white" : "text-[var(--color-text-muted)] hover:text-[var(--color-ink)]"
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        {tab === "search" && (
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search ${categoryConfig.label.toLowerCase()}...`}
            className="glass w-full h-14 rounded-full bg-white/60 px-6 text-[15px]"
            aria-label="Search products to compare"
          />
        )}

        {categoryProducts.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">Loading products...</p>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={tab === "saved" ? "Saved products" : "Search results"}>
              {pickerRows.map(({ product, rating, strengths }) => (
                <li key={product.id}>
                  <ProductTile product={product} rating={rating} strengths={strengths} selected={isSelected(product.id)}>
                    {tileAction(product)}
                  </ProductTile>
                </li>
              ))}
            </ul>
            {tab === "search" && searchResults.length === 0 && <p className="px-1 text-sm text-[var(--color-text-muted)]">No products match that search.</p>}
            {tab === "saved" && savedHere.length === 0 && (
              <p className="px-1 text-sm text-[var(--color-text-muted)]">
                {savedIds.length === 0
                  ? "You have not saved any products yet. Tap Save on a product to keep it here for comparing."
                  : `None of your saved products are in ${categoryConfig.label}.`}
              </p>
            )}
            {tab === "saved" && otherCategorySaved.length > 0 && (
              <div className="rounded-[var(--radius-card)] border border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] p-4">
                <p className="text-sm font-semibold text-[var(--color-text)]">Saved in other categories</p>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">Products are compared within one category. Switching clears your current comparison.</p>
                <ul className="mt-3 flex flex-col gap-2">
                  {otherCategorySaved.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate" title={item.name ?? undefined}>
                        {item.name ? shortProductName(item.name) : "Saved product"}
                      </span>
                      <button type="button" onClick={() => changeCategory(item.category as CategoryId)} className="btn-pop bg-[var(--color-bg-raised)] px-3 py-1.5 text-xs">
                        Open {getCategoryConfig(item.category as CategoryId).label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="priorities-heading" className="flex flex-col gap-3">
        <h2 id="priorities-heading" className="text-[28px] font-light">
          What matters to you
        </h2>
        <PriorityChips priorities={categoryConfig.priorities} selected={priorities} onToggle={togglePriority} max={MAX_PRIORITIES} />
      </section>

      {!canCompare ? (
        <div className="rounded-[var(--radius-card)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] p-8 text-center">
          <p className="text-lg font-semibold text-[var(--color-text)]">Pick at least two products</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--color-text-muted)]">
            Add two or three products above and you will see them side by side, with how their reviews fit your priorities.
          </p>
        </div>
      ) : (
        <>
          {autoPicked && weak.length === 0 && (
            <p role="status" className="flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-[var(--color-primary-bg)] px-4 py-2.5 text-sm text-[var(--color-text)]">
              <span aria-hidden="true" className="text-[var(--color-primary)]">✦</span>
              We picked the priorities these products have the most reviews for, so every verdict below rests on real reviews. Change them in &ldquo;What matters to you&rdquo; any time.
            </p>
          )}
          {weak.length > 0 && (
            <div role="status" className="flex flex-col gap-3 rounded-[var(--radius-card)] glass border-[rgba(160,140,250,.45)] p-4">
              <p className="text-sm font-semibold text-[var(--color-text)]">Some priorities do not have enough reviews to judge</p>
              <ul className="flex flex-col gap-1 text-sm text-[var(--color-text)]">
                {weak.map((w) => (
                  <li key={w.key}>
                    <strong>{w.label}</strong>: too few reviews mention it for {w.weakProductIds.map(nameOf).join(" and ")}.
                  </li>
                ))}
              </ul>
              {suggestions.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-xs text-[var(--color-text-muted)]">These products all have enough reviews for:</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {suggestions.map((s) => (
                      <span key={s.key} className="chip border-[var(--color-line)] bg-[var(--color-bg-raised)] text-[var(--color-text)]">
                        {s.label}
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPriorities(suggestions.map((s) => s.key).slice(0, MAX_PRIORITIES))}
                      className="btn-dark min-h-11 px-4 py-2 text-sm"
                    >
                      Compare on these instead
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[var(--color-text-muted)]">
                  These products have little review evidence on any of this category&apos;s priorities. Try a product with more reviews, or the facts above (price, ratings, specs) for now.
                </p>
              )}
            </div>
          )}
          <CompareTable
            products={compareProducts}
            ratings={ratings}
            priorities={priorities}
            priorityLabels={priorityLabels}
            insights={isLoading ? null : insights}
            onRemove={toggle}
            coverage={coverage}
          />
        </>
      )}

      {canCompare && (
        <AskPanel
          mode="compare"
          category={category}
          productIds={compareProducts.map((p) => p.id)}
          reviewVersions={Object.fromEntries(compareProducts.map((p) => [p.id, p.reviewVersion ?? 0]))}
          priorities={priorities}
        />
      )}
    </div>
    </div>
  );
}
