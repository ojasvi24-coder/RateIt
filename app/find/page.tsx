"use client";

import { Suspense, useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { PriorityChips } from "@/components/PriorityChips";
import { ProductCard } from "@/components/ProductCard";
import { EmptyState } from "@/components/EmptyState";
import { CompareTray } from "@/components/CompareTray";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import type { AggregateRating, CategoryId, Insight, Product, PriorityKey } from "@/lib/types";
import type { PopulatedCategory } from "@/lib/catalogStats";

type SortKey = "match" | "rating";
type FilterKey = "all" | "good_fit";
type BudgetKey = "any" | "25" | "50" | "100" | "250";

const BUDGET_MAX_CENTS: Record<BudgetKey, number | null> = {
  any: null,
  "25": 2500,
  "50": 5000,
  "100": 10000,
  "250": 25000,
};

const MAX_PRIORITIES = 3;
const RESULTS_PAGE_SIZE = 20;

type Explanation = { text: string; kind: "strength" | "tradeoff"; attribute: string };
type ResultRow = { productId: string; insight: Insight; explanations: Explanation[] };
type RankerName = "trained" | "baseline";

function defaultPrioritiesFor(category: CategoryId): PriorityKey[] {
  return getCategoryConfig(category).priorities.slice(0, 3).map((p) => p.key);
}

function FindPageInner() {
  const searchParams = useSearchParams();
  const categoryFromUrl = searchParams.get("category");
  const priorityFromUrl = searchParams.get("priority");
  // A link such as the home page's "Best headphones for comfort" arrives with one priority and
  // runs the ranking once, as soon as that category's products have loaded.
  const autoRan = useRef(false);

  // Which categories a shopper can actually pick: only ones with at least one real,
  // reviewed product (see getPopulatedCategories). Starts empty until the fetch resolves,
  // so the category picker and everything that depends on a chosen category waits for it
  // rather than defaulting to a hardcoded category that might not have any products.
  const [populatedCategories, setPopulatedCategories] = useState<PopulatedCategory[]>([]);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  // Set when the URL asked for a real category that has no products meeting the site's
  // bar (U.S. price, a working photo, enough substantive reviews). Shown as an explicit
  // empty state instead of silently switching the shopper to a different category.
  const [unavailableCategoryLabel, setUnavailableCategoryLabel] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryId | null>(null);
  // Only categories with real imported subcategory data declare a subcategories list
  // (see data/categories/*.json); the select below renders only when one exists.
  const [subcategoryKey, setSubcategoryKey] = useState<string | null>(null);
  const [step, setStep] = useState<"priorities" | "results">("priorities");
  const [selected, setSelected] = useState<PriorityKey[]>([]);
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoryProducts, setCategoryProducts] = useState<{ product: Product; rating: AggregateRating }[]>([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [sort, setSort] = useState<SortKey>("match");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [budget, setBudget] = useState<BudgetKey>("any");
  const [ranker, setRanker] = useState<RankerName | null>(null);
  // A real category can hold 1,000+ matching products; rendering every ProductCard at
  // once is unusable (and was slow enough to be a real performance problem). Shown count
  // resets to one page whenever the result set itself would change shape.
  const [shownCount, setShownCount] = useState(RESULTS_PAGE_SIZE);
  const [, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/categories")
      .then((res) => res.json())
      .then((data: { categories: PopulatedCategory[] }) => {
        if (cancelled) return;
        setPopulatedCategories(data.categories);
        setCategoriesLoaded(true);
        const fromUrl = data.categories.find((c) => c.category === categoryFromUrl);
        if (categoryFromUrl && !fromUrl && isKnownCategory(categoryFromUrl)) {
          setUnavailableCategoryLabel(getCategoryConfig(categoryFromUrl).label);
        }
        const initial = fromUrl?.category ?? data.categories[0]?.category;
        if (initial) {
          setCategory(initial);
          const validFromUrl = fromUrl && priorityFromUrl && getCategoryConfig(initial).priorities.some((p) => p.key === priorityFromUrl);
          setSelected(validFromUrl ? [priorityFromUrl as PriorityKey] : defaultPrioritiesFor(initial));
        }
      });
    return () => {
      cancelled = true;
    };
    // Only ever run once: the category param is read as an initial value, same as before.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categoryConfig = category ? getCategoryConfig(category) : null;

  useEffect(() => {
    if (!category) return;
    let cancelled = false;
    startTransition(() => setProductsLoaded(false));
    const query = subcategoryKey
      ? `/api/products?category=${category}&subcategory=${subcategoryKey}`
      : `/api/products?category=${category}`;
    fetch(query)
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
  }, [category, subcategoryKey, startTransition]);

  const changeCategory = (next: CategoryId) => {
    setCategory(next);
    setSelected(defaultPrioritiesFor(next));
    setSubcategoryKey(null);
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

  const runSearch = async (priorities: PriorityKey[], budgetKey: BudgetKey = budget) => {
    if (categoryProducts.length === 0) return;
    setIsLoading(true);
    setError(null);
    try {
      // The shopper's budget and subcategory are sent as filters: the server removes products
      // that fail them BEFORE ranking, so no ranker can bring one back.
      const response = await fetch("/api/rank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          priorities,
          budgetCents: BUDGET_MAX_CENTS[budgetKey] ?? undefined,
          subcategoryKey: subcategoryKey ?? undefined,
        }),
      });
      if (!response.ok) throw new Error("Request failed");
      const data = (await response.json()) as { results: ResultRow[]; ranker: RankerName };
      setRanker(data.ranker);
      setResults(data.results);
      setShownCount(RESULTS_PAGE_SIZE);
      setStep("results");
    } catch {
      setError("Something went wrong finding matches. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (autoRan.current || !productsLoaded || !category || !priorityFromUrl) return;
    if (!getCategoryConfig(category).priorities.some((p) => p.key === priorityFromUrl)) return;
    autoRan.current = true;
    // Starts one fetch from a link's URL; the state it sets is the loading flag of that fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void runSearch([priorityFromUrl as PriorityKey], "any");
    // runSearch is recreated every render; this must run once, when the products first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productsLoaded, category]);

  if (!categoriesLoaded) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10">
        <p className="text-sm text-[var(--color-text-muted)]">Loading categories...</p>
      </div>
    );
  }

  if (!category || !categoryConfig) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10">
        <EmptyState
          title={unavailableCategoryLabel ? `No ${unavailableCategoryLabel.toLowerCase()} products yet` : "No products yet"}
          body="RateIt only shows a product when it has a U.S. price in dollars, a working photo, and at least 5 detailed reviews. No product meets that bar right now. Check back soon, or request a product."
          action={{ href: "/feedback", label: "Request a product" }}
        />
      </div>
    );
  }

  if (step === "results" && results) {
    const preBudgetRows = results
      .map((row) => {
        const match = categoryProducts.find((p) => p.product.id === row.productId);
        return match ? { ...row, rating: match.rating, product: match.product } : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .filter((r) => filter === "all" || r.insight.overallFitLabel === "good_fit");

    const rows = preBudgetRows
      .sort((a, b) => {
        if (sort === "rating") return (b.rating.average ?? -1) - (a.rating.average ?? -1);
        return b.insight.score - a.insight.score;
      });


    return (
      <div className="max-w-5xl mx-auto px-4 py-10 flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-serif-heading">
              {subcategoryKey
                ? categoryConfig.subcategories?.find((s) => s.key === subcategoryKey)?.label ?? categoryConfig.label
                : categoryConfig.label}{" "}
              ranked for you
            </h1>
            <p className="text-sm text-[var(--color-text-muted)] mt-1">
              Ranked by fit to the priorities you chose, not by popularity.
              {ranker ? ` Ordering: ${ranker === "trained" ? "trained priority-matching model" : "rule-based baseline"}.` : ""}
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
              onChange={(e) => {
                setSort(e.target.value as SortKey);
                setShownCount(RESULTS_PAGE_SIZE);
              }}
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
              onChange={(e) => {
                setFilter(e.target.value as FilterKey);
                setShownCount(RESULTS_PAGE_SIZE);
              }}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-2 py-1.5"
            >
              <option value="all">All results</option>
              <option value="good_fit">Good fit only</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="budget-select" className="text-[var(--color-text-muted)]">
              Budget
            </label>
            <select
              id="budget-select"
              value={budget}
              onChange={(e) => {
                const next = e.target.value as BudgetKey;
                setBudget(next);
                setShownCount(RESULTS_PAGE_SIZE);
                // A budget is a filter: re-rank on the server (an in-memory ranking, no database
                // query when the category index is warm).
                void runSearch(selected, next);
              }}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-2 py-1.5"
            >
              <option value="any">No budget limit</option>
              <option value="25">Under $25</option>
              <option value="50">Under $50</option>
              <option value="100">Under $100</option>
              <option value="250">Under $250</option>
            </select>
          </div>
        </div>
        {budget !== "any" && (
          <p className="text-xs text-[var(--color-text-muted)]">
            A budget only counts prices checked in the last 30 days. Products whose price is not current are left out, since we will not guess.
          </p>
        )}

        {rows.length === 0 ? (
          <EmptyState
            title="No matches yet"
            body="Try choosing different priorities, the other filter, or a higher budget, or check back as more review data is added."
          />
        ) : (
          <>
            <p className="text-sm text-[var(--color-text-muted)]">
              {rows.length} product{rows.length === 1 ? "" : "s"} match
            </p>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {rows.slice(0, shownCount).map((row) => (
                <ProductCard key={row.productId} product={row.product} insight={row.insight} rating={row.rating} explanations={row.explanations} />
              ))}
            </ul>
            {shownCount < rows.length && (
              <button
                type="button"
                onClick={() => setShownCount((c) => c + RESULTS_PAGE_SIZE)}
                className="btn-pop self-start bg-[var(--color-bg-raised)] px-5 py-2.5 text-sm text-[var(--color-text)]"
              >
                Load {Math.min(RESULTS_PAGE_SIZE, rows.length - shownCount)} more ({rows.length - shownCount} left)
              </button>
            )}
          </>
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

      {unavailableCategoryLabel && (
        <div className="mb-4">
          <EmptyState
            title={`No ${unavailableCategoryLabel.toLowerCase()} products yet`}
            body="RateIt only shows a product when it has a U.S. price in dollars, a working photo, and at least 5 detailed reviews. No product in this category meets that bar yet. Here are the categories that do."
            action={{ href: "/feedback", label: "Request a product" }}
          />
        </div>
      )}

      <div className="card p-6 flex flex-col gap-8">
        <div>
          <span className="block text-sm font-medium text-[var(--color-text)] mb-2">Category</span>
          <ul className="flex flex-wrap gap-2" aria-label="Category">
            {populatedCategories.map((cfg) => (
              <li key={cfg.category}>
                <button
                  type="button"
                  aria-pressed={category === cfg.category}
                  onClick={() => changeCategory(cfg.category)}
                  className={`rounded-full border-2 px-4 py-2 text-sm font-semibold ${
                    category === cfg.category
                      ? "border-[var(--color-ink)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)] shadow-[var(--shadow-pop-sm)]"
                      : "border-[var(--color-border-strong)] text-[var(--color-text)]"
                  }`}
                >
                  {cfg.label}
                </button>
              </li>
            ))}
          </ul>
        </div>

        {categoryConfig.subcategories && categoryConfig.subcategories.length > 0 && (
          <div>
            <label htmlFor="subcategory-select" className="block text-sm font-medium text-[var(--color-text)] mb-2">
              Narrow it down (optional)
            </label>
            <select
              id="subcategory-select"
              value={subcategoryKey ?? ""}
              onChange={(e) => setSubcategoryKey(e.target.value || null)}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
            >
              <option value="">All of {categoryConfig.label.toLowerCase()}</option>
              {categoryConfig.subcategories.map((sub) => (
                <option key={sub.key} value={sub.key}>
                  {sub.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <PriorityChips
          priorities={categoryConfig.priorities}
          selected={selected}
          onToggle={togglePriority}
          max={MAX_PRIORITIES}
        />


        {error && <p className="text-sm text-[var(--color-primary-dark)]">{error}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => runSearch(selected)}
            disabled={isLoading || categoryProducts.length === 0}
            className="btn-pop bg-[var(--color-primary-dark)] text-white px-6 py-3 text-sm disabled:opacity-60"
          >
            {isLoading ? "Finding matches..." : "Show my results"}
          </button>
          <button
            type="button"
            onClick={() => {
              const defaults = defaultPrioritiesFor(category);
              setSelected(defaults);
                        runSearch(defaults);
            }}
            disabled={isLoading || categoryProducts.length === 0}
            className="btn-pop bg-[var(--color-bg-raised)] px-6 py-3 text-sm text-[var(--color-text)] disabled:opacity-60"
          >
            Skip, use defaults
          </button>
          {!productsLoaded && (
            <span className="text-xs text-[var(--color-text-muted)]">Loading products...</span>
          )}
        </div>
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
