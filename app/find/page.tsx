"use client";

import { Suspense, useEffect, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { PriorityChips } from "@/components/PriorityChips";
import { ProductCard } from "@/components/ProductCard";
import { EmptyState } from "@/components/EmptyState";
import { CompareTray } from "@/components/CompareTray";
import { getAllCategoryConfigs, isKnownCategory } from "@/lib/matching/categories";
import type { AggregateRating, CategoryId, Insight, Product, PriorityKey } from "@/lib/types";

type SortKey = "match" | "rating";
type FilterKey = "all" | "good_fit";

const CATEGORY_CONFIGS = Object.fromEntries(getAllCategoryConfigs().map((cfg) => [cfg.category, cfg]));
const DEFAULT_CATEGORY = getAllCategoryConfigs()[0].category;

const MAX_PRIORITIES = 3;

type ResultRow = { productId: string; insight: Insight };

function defaultPrioritiesFor(category: CategoryId): PriorityKey[] {
  return CATEGORY_CONFIGS[category].priorities.slice(0, 3).map((p) => p.key);
}

function FindPageInner() {
  const searchParams = useSearchParams();
  const categoryFromUrl = searchParams.get("category");
  const initialCategory =
    categoryFromUrl && isKnownCategory(categoryFromUrl) ? categoryFromUrl : DEFAULT_CATEGORY;

  const [category, setCategory] = useState<CategoryId>(initialCategory);
  const [step, setStep] = useState<"priorities" | "results">("priorities");
  const [selected, setSelected] = useState<PriorityKey[]>(defaultPrioritiesFor(initialCategory));
  const [customPriority, setCustomPriority] = useState("");
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoryProducts, setCategoryProducts] = useState<{ product: Product; rating: AggregateRating }[]>([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [sort, setSort] = useState<SortKey>("match");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [, startTransition] = useTransition();

  const categoryConfig = CATEGORY_CONFIGS[category];

  useEffect(() => {
    let cancelled = false;
    startTransition(() => setProductsLoaded(false));
    fetch(`/api/products?category=${category}`)
      .then((res) => res.json())
      .then((data: { products: { product: Product; rating: AggregateRating }[] }) => {
        if (cancelled) return;
        startTransition(() => {
          setCategoryProducts(data.products);
          setProductsLoaded(true);
        });
      });
    return () => {
      cancelled = true;
    };
  }, [category, startTransition]);

  const changeCategory = (next: CategoryId) => {
    setCategory(next);
    setSelected(defaultPrioritiesFor(next));
    setCustomPriority("");
    setStep("priorities");
    setResults(null);
  };

  const togglePriority = (key: PriorityKey) => {
    setSelected((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= MAX_PRIORITIES) return prev;
      return [...prev, key];
    });
  };

  const runSearch = async (priorities: PriorityKey[]) => {
    if (categoryProducts.length === 0) return;
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productIds: categoryProducts.map((row) => row.product.id),
          priorities,
          customKeyword: customPriority.trim() || undefined,
        }),
      });
      if (!response.ok) throw new Error("Request failed");
      const data = (await response.json()) as { results: ResultRow[] };
      setResults(data.results);
      setStep("results");
    } catch {
      setError("Something went wrong finding matches. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  if (step === "results" && results) {
    const rows = results
      .map((row) => {
        const match = categoryProducts.find((p) => p.product.id === row.productId);
        return match ? { ...row, rating: match.rating, product: match.product } : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .filter((r) => filter === "all" || r.insight.overallFitLabel === "good_fit")
      .sort((a, b) => {
        if (sort === "rating") return (b.rating.average ?? -1) - (a.rating.average ?? -1);
        return b.insight.score - a.insight.score;
      });

    return (
      <div className="max-w-5xl mx-auto px-4 py-10 flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-serif-heading">{categoryConfig.label} ranked for you</h1>
            <p className="text-sm text-[var(--color-text-muted)] mt-1">
              Ranked by fit to the priorities you chose, not by popularity.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setStep("priorities")}
            className="text-sm font-medium text-[var(--color-primary-dark)] underline"
          >
            Change priorities
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-sm">
          <div className="flex items-center gap-2">
            <label htmlFor="sort-select" className="text-[var(--color-text-muted)]">
              Sort by
            </label>
            <select
              id="sort-select"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-2 py-1.5"
            >
              <option value="match">Best match to your priorities</option>
              <option value="rating">Highest rated</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="filter-select" className="text-[var(--color-text-muted)]">
              Show
            </label>
            <select
              id="filter-select"
              value={filter}
              onChange={(e) => setFilter(e.target.value as FilterKey)}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-2 py-1.5"
            >
              <option value="all">All results</option>
              <option value="good_fit">Good fit only</option>
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No matches yet"
            body="Try choosing different priorities or the other filter, or check back as more review data is added."
          />
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rows.map((row) => (
              <ProductCard key={row.productId} product={row.product} insight={row.insight} rating={row.rating} />
            ))}
          </ul>
        )}
        <CompareTray category={category} />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-serif-heading">What matters most to you?</h1>
        <p className="text-sm text-[var(--color-text-muted)] mt-2">
          Pick a category, then up to {MAX_PRIORITIES} priorities. We started you off with
          the priorities most shoppers in our early research cared about.
        </p>
      </div>

      <div className="card p-6 flex flex-col gap-8">
        <div>
          <span className="block text-sm font-medium text-[var(--color-text)] mb-2">Category</span>
          <ul className="flex flex-wrap gap-2" aria-label="Category">
            {Object.values(CATEGORY_CONFIGS).map((cfg) => (
              <li key={cfg.category}>
                <button
                  type="button"
                  aria-pressed={category === cfg.category}
                  onClick={() => changeCategory(cfg.category)}
                  className={`rounded-full border px-4 py-2 text-sm font-medium ${
                    category === cfg.category
                      ? "border-[var(--color-primary)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]"
                      : "border-[var(--color-border)] text-[var(--color-text)]"
                  }`}
                >
                  {cfg.label}
                </button>
              </li>
            ))}
          </ul>
        </div>

        {productsLoaded && categoryProducts.length === 0 ? (
          <EmptyState
            title={`No products in ${categoryConfig.label} yet`}
            body="This category's matching logic is ready, it just has no products stored yet. Request this product, or if you operate RateIt, import real reviews for it."
            action={{ href: "/feedback", label: "Request a product" }}
          />
        ) : (
          <>
            <PriorityChips
              priorities={categoryConfig.priorities}
              selected={selected}
              onToggle={togglePriority}
              max={MAX_PRIORITIES}
            />

            <div>
              <label htmlFor="custom-priority" className="block text-sm font-medium text-[var(--color-text)]">
                Add your own priority (optional)
              </label>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">
                We will do a plain keyword match against review text and label it as such.
              </p>
              <input
                id="custom-priority"
                type="text"
                value={customPriority}
                onChange={(e) => setCustomPriority(e.target.value)}
                placeholder="for example, lightweight"
                className="mt-2 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
              />
            </div>

            {error && <p className="text-sm text-[var(--color-primary-dark)]">{error}</p>}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => runSearch(selected)}
                disabled={isLoading || categoryProducts.length === 0}
                className="rounded-full bg-[var(--color-primary-dark)] text-white px-6 py-3 text-sm font-medium disabled:opacity-60"
              >
                {isLoading ? "Finding matches..." : "Show my results"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const defaults = defaultPrioritiesFor(category);
                  setSelected(defaults);
                  setCustomPriority("");
                  runSearch(defaults);
                }}
                disabled={isLoading || categoryProducts.length === 0}
                className="rounded-full border border-[var(--color-border)] px-6 py-3 text-sm font-medium text-[var(--color-text)] disabled:opacity-60"
              >
                Skip, use defaults
              </button>
              {!productsLoaded && (
                <span className="text-xs text-[var(--color-text-muted)]">Loading products...</span>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function FindPage() {
  return (
    <Suspense fallback={null}>
      <FindPageInner />
    </Suspense>
  );
}
