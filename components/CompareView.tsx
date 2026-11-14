"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { getCategoryConfig } from "@/lib/matching/categories";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { shortProductName } from "@/lib/productDisplayName";
import { useCompareSelection } from "@/lib/compareSelection";
import type {
  AggregateRating,
  AttributeFit,
  CategoryId,
  FitLabel,
  Insight,
  Product,
  PriorityKey,
  Review,
} from "@/lib/types";
import type { PopulatedCategory } from "@/lib/catalogStats";
import { PriorityChips } from "@/components/PriorityChips";
import { FitBadge } from "@/components/FitBadge";
import { EmptyState } from "@/components/EmptyState";
import { ProductPhoto } from "@/components/ProductPhoto";
import { CompareFacts } from "@/components/CompareFacts";
import type { ComparisonAvailability } from "@/lib/catalog/comparison";

/** Same 3-line shape as app/api/assistant's AssistantResult: one consistent AI-answer
 * contract across /ask and /compare. */
interface CompareAnswerLine {
  product: Product;
  line: string;
  supportingReviews: Review[];
}

interface CompareRecommendation {
  bestMatch: CompareAnswerLine | null;
  mostImportantTradeoff: CompareAnswerLine | null;
  alternative: CompareAnswerLine | null;
  whenItDepends: string | null;
  evidenceGaps: string[];
  evidenceLimited: boolean;
}

const MAX_PRIORITIES = 3;
const SEARCH_RESULTS_LIMIT = 8;

/** Ordering used only to mark which product has the strongest evidence for one priority
 * row (never the only way that's conveyed: FitBadge already pairs an icon with text, this
 * adds a second, textual "Best here" marker, not a color-only signal). good_fit is the
 * clearest positive signal; mixed (real positive and negative evidence) is more informative
 * than trade_off alone; no evidence at all ranks last. */
const FIT_RANK: Record<FitLabel, number> = { good_fit: 3, mixed: 2, trade_off: 1, not_enough_reviews: 0 };

interface RowCell {
  label: FitLabel;
  fit: AttributeFit | undefined;
}

function rowCellFor(insight: Insight | undefined, priorityKey: PriorityKey): RowCell {
  const fit = [...(insight?.goodFit ?? []), ...(insight?.tradeOffs ?? [])].find((f) => f.priorityKey === priorityKey);
  if (fit) return { label: fit.label, fit };
  return { label: "not_enough_reviews", fit: undefined };
}

/** The product id(s) with the strongest evidence for this priority, across the products
 * being compared. Empty when every product ties (never force a single "winner" on a tie). */
function bestProductIdsForRow(cells: { productId: string; cell: RowCell }[]): Set<string> {
  const maxRank = Math.max(...cells.map((c) => FIT_RANK[c.cell.label]));
  const atMax = cells.filter((c) => FIT_RANK[c.cell.label] === maxRank);
  if (atMax.length === cells.length || maxRank === FIT_RANK.not_enough_reviews) return new Set();
  return new Set(atMax.map((c) => c.productId));
}

export function CompareView({
  initialCategory,
  initialIds,
  initialPriorities,
}: {
  initialCategory: CategoryId;
  initialIds: string[];
  initialPriorities: PriorityKey[];
}) {
  const { ids: selectedIds, toggle, clear, isSelected, max } = useCompareSelection();
  const [populatedCategories, setPopulatedCategories] = useState<PopulatedCategory[]>([]);
  const [category, setCategory] = useState<CategoryId>(initialCategory);
  const [categoryProducts, setCategoryProducts] = useState<{ product: Product; rating: AggregateRating }[]>([]);
  const [priorities, setPriorities] = useState<PriorityKey[]>(initialPriorities);
  const [searchQuery, setSearchQuery] = useState("");
  const [insights, setInsights] = useState<Record<string, Insight> | null>(null);
  const [isLoading, startTransition] = useTransition();
  const [recommendation, setRecommendation] = useState<CompareRecommendation | null>(null);
  const [recStatus, setRecStatus] = useState<"idle" | "loading" | "done" | "not_configured" | "error" | "unavailable">("idle");
  const [recMessage, setRecMessage] = useState<string | null>(null);
  // Selected products that can no longer be compared (a stale link or a stored selection),
  // identified by name so the shopper can swap them for another product.
  const [staleItems, setStaleItems] = useState<ComparisonAvailability[]>([]);
  const [seededFromLink, setSeededFromLink] = useState(false);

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
      .then((data: { products: { product: Product; rating: AggregateRating }[] }) => {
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
    setPriorities(getCategoryConfig(next).priorities.slice(0, 3).map((p) => p.key));
    setSearchQuery("");
    setRecommendation(null);
    setRecStatus("idle");
  };

  const togglePriority = (key: PriorityKey) => {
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

  useEffect(() => {
    startTransition(() => {
      setRecommendation(null);
      setRecStatus("idle");
      setRecMessage(null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validSelectedIds.join(","), priorities.join(",")]);

  const getRecommendation = async () => {
    setRecStatus("loading");
    try {
      const res = await fetch("/api/assistant/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: validSelectedIds, priorities }),
      });
      if (res.status === 503) {
        setRecStatus("not_configured");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
        setRecMessage(body.error ?? null);
        setRecStatus(body.code === "unavailable" ? "unavailable" : "error");
        return;
      }
      const data = (await res.json()) as CompareRecommendation;
      setRecommendation(data);
      setRecStatus("done");
    } catch {
      setRecStatus("error");
    }
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pool = q ? categoryProducts.filter(({ product }) => product.name.toLowerCase().includes(q)) : categoryProducts;
    return pool.slice(0, SEARCH_RESULTS_LIMIT);
  }, [categoryProducts, searchQuery]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-serif-heading">Compare products</h1>
        <p className="text-sm text-[var(--color-text-muted)] mt-1">
          Choose up to {max} products and up to {MAX_PRIORITIES} priorities.
        </p>
      </div>

      {populatedCategories.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-[var(--color-text)]">Category</h2>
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
      )}

      {validSelectedIds.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-[var(--color-text)]">Selected to compare</h2>
          <ul className="flex flex-wrap gap-2" aria-label="Selected products">
            {compareProducts.map((product) => (
              <li key={product.id}>
                <span className="chip bg-[var(--color-primary-bg)] border-[var(--color-ink)] text-[var(--color-primary-dark)] pr-1.5">
                  {shortProductName(product.name)}
                  <button
                    type="button"
                    onClick={() => toggle(product.id)}
                    aria-label={`Remove ${product.name} from comparison`}
                    className="ml-1 rounded-full w-5 h-5 inline-flex items-center justify-center hover:bg-[var(--color-primary)] hover:text-white"
                  >
                    &times;
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {staleItems.length > 0 && (
        <div role="alert" className="rounded-[var(--radius-card)] border-2 border-[var(--color-gold)] bg-[var(--color-gold-bg)] p-4 flex flex-col gap-2">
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

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-[var(--color-text)]">Search products to compare</h2>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={`Search ${categoryConfig.label.toLowerCase()}...`}
          className="w-full rounded-full border-2 border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] px-4 py-2.5 text-sm"
          aria-label="Search products to compare"
        />
        {categoryProducts.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">Loading products...</p>
        ) : (
          <ul className="flex flex-col gap-2 max-h-96 overflow-y-auto" aria-label="Search results">
            {searchResults.map(({ product, rating }) => {
              const selected = isSelected(product.id);
              const disabled = !selected && selectedIds.length >= max;
              return (
                <li key={product.id}>
                  <div className="card flex items-center gap-3 p-3">
                    <ProductPhoto
                      photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                      category={product.category}
                      name={product.name}
                      className="w-12 h-12 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate" title={product.name}>
                        {shortProductName(product.name)}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {product.brand} &middot; {formatPrice(product)}
                        {priceDisplayLabel(product) && <span title={product.priceText ?? undefined}> {priceDisplayLabel(product)}</span>}
                        {" "}&middot; {rating.totalReviews} review
                        {rating.totalReviews === 1 ? "" : "s"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggle(product.id)}
                      disabled={disabled}
                      aria-pressed={selected}
                      className={`btn-pop px-3 py-1.5 text-xs shrink-0 disabled:opacity-50 ${
                        selected
                          ? "bg-[var(--color-primary-dark)] text-white"
                          : "bg-[var(--color-bg-raised)] text-[var(--color-text)]"
                      }`}
                    >
                      {selected ? "Remove" : "Add"}
                    </button>
                  </div>
                </li>
              );
            })}
            {searchResults.length === 0 && (
              <p className="text-sm text-[var(--color-text-muted)] px-1">No products match that search.</p>
            )}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-[var(--color-text)]">Priorities</h2>
        <PriorityChips
          priorities={categoryConfig.priorities}
          selected={priorities}
          onToggle={togglePriority}
          max={MAX_PRIORITIES}
        />
      </div>

      {canCompare && (
        <CompareFacts
          products={compareProducts}
          ratings={Object.fromEntries(categoryProducts.map((row) => [row.product.id, row.rating]))}
          priorities={priorities}
        />
      )}

      {!canCompare ? (
        <EmptyState
          title="Pick at least two products"
          body="Search above and add two or three products to see them side by side."
        />
      ) : isLoading || !insights ? (
        <p className="text-sm text-[var(--color-text-muted)]">Comparing...</p>
      ) : (
        <div>
          {/* Stacked cards below sm: a real reflow, not just a scrollable table, since a
              480px-wide table is still hard to use on a 375px phone. */}
          <div className="sm:hidden flex flex-col gap-4">
            {compareProducts.map((product) => (
              <div
                key={product.id}
                className={`card p-4 flex flex-col gap-3 ${
                  recommendation?.bestMatch?.product.id === product.id ? "border-[var(--color-primary)]" : ""
                }`}
              >
                <div className="flex items-center gap-3">
                  <ProductPhoto
                    photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                    category={product.category}
                    name={product.name}
                    className="w-12 h-12 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/products/${product.id}?p=${priorities.join(",")}`}
                      className="underline font-medium"
                      title={product.name}
                    >
                      {shortProductName(product.name)}
                    </Link>
                    <p className="text-xs text-[var(--color-text-muted)]" title={product.priceText ?? undefined}>
                      {formatPrice(product)} {priceDisplayLabel(product)}
                    </p>
                  </div>
                  {recommendation?.bestMatch?.product.id === product.id && (
                    <span className="chip border-[var(--color-ink)] text-[var(--color-primary-dark)] bg-[var(--color-bg-raised)] shrink-0">
                      AI pick
                    </span>
                  )}
                </div>
                <ul className="flex flex-col gap-2">
                  {priorities.map((priorityKey) => {
                    const def = categoryConfig.priorities.find((p) => p.key === priorityKey);
                    const cell = rowCellFor(insights[product.id], priorityKey);
                    const rowCells = compareProducts.map((p) => ({
                      productId: p.id,
                      cell: rowCellFor(insights[p.id], priorityKey),
                    }));
                    const isBest = bestProductIdsForRow(rowCells).has(product.id);
                    return (
                      <li key={priorityKey} className="flex flex-col gap-1 border-t border-[var(--color-border)] pt-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[var(--color-text-muted)]">
                            {def?.label ?? priorityKey}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <FitBadge label={cell.label} emptyText="No review evidence" />
                            {isBest && (
                              <span className="text-xs font-semibold text-[var(--color-good)]">Best here</span>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-[var(--color-text-muted)]">
                          {cell.fit ? cell.fit.summary : "No review mentions this priority for this product."}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          {/* Table at sm and up: horizontal scroll is fine once there's room for more
              than one column to actually show at once. */}
          <div className="hidden sm:block overflow-x-auto">
          <table className="w-full border-collapse text-sm min-w-[480px]">
            <thead>
              <tr className="sticky top-0 bg-[var(--color-bg)]">
                <th scope="col" className="text-left p-2 border-b-2 border-[var(--color-ink)]">
                  Priority
                </th>
                {compareProducts.map((product) => (
                  <th
                    key={product.id}
                    scope="col"
                    className={`text-left p-3 border-b-2 align-top ${
                      recommendation?.bestMatch?.product.id === product.id
                        ? "border-[var(--color-ink)] bg-[var(--color-primary-bg)]"
                        : "border-[var(--color-ink)]"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <ProductPhoto
                        photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                        category={product.category}
                        name={product.name}
                        className="w-10 h-10 shrink-0"
                      />
                      <div>
                        <Link
                          href={`/products/${product.id}?p=${priorities.join(",")}`}
                          className="underline"
                          title={product.name}
                        >
                          {shortProductName(product.name)}
                        </Link>
                        <p
                          className="text-xs font-normal text-[var(--color-text-muted)]"
                          title={product.priceText ?? undefined}
                        >
                          {formatPrice(product)} {priceDisplayLabel(product)}
                        </p>
                      </div>
                    </div>
                    {recommendation?.bestMatch?.product.id === product.id && (
                      <span className="chip mt-2 border-[var(--color-ink)] text-[var(--color-primary-dark)] bg-[var(--color-bg-raised)]">
                        AI pick
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {priorities.map((priorityKey) => {
                const def = categoryConfig.priorities.find((p) => p.key === priorityKey);
                const rowCells = compareProducts.map((p) => ({
                  productId: p.id,
                  cell: rowCellFor(insights[p.id], priorityKey),
                }));
                const bestIds = bestProductIdsForRow(rowCells);
                return (
                  <tr key={priorityKey}>
                    <th scope="row" className="text-left p-2 border-b border-[var(--color-border)] font-medium">
                      {def?.label ?? priorityKey}
                    </th>
                    {compareProducts.map((product) => {
                      const cell = rowCellFor(insights[product.id], priorityKey);
                      return (
                        <td key={product.id} className="p-2 border-b border-[var(--color-border)] align-top">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1.5">
                              <FitBadge label={cell.label} emptyText="No review evidence" />
                              {bestIds.has(product.id) && (
                                <span className="text-xs font-semibold text-[var(--color-good)]">Best</span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--color-text-muted)]">
                              {cell.fit
                                ? `${cell.fit.summary} (${cell.fit.supportingReviewIds.length} reviews)`
                                : "No review mentions this priority for this product."}
                            </p>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {canCompare && insights && (
        <div className="card p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-lg font-serif-heading">AI-assisted recommendation</h2>
            {recStatus !== "loading" && (
              <button
                type="button"
                onClick={getRecommendation}
                className="btn-pop bg-[var(--color-primary-dark)] text-white px-4 py-2 text-sm"
              >
                {recommendation ? "Ask again" : "Get AI recommendation"}
              </button>
            )}
          </div>
          <p className="text-xs text-[var(--color-text-muted)]">
            Uses an AI model (via Groq) to read only the reviews shown above for these products.
            This is a real, metered API call, run only when you click the button.
          </p>
          {recStatus === "loading" && (
            <p className="text-sm text-[var(--color-text-muted)]">Thinking...</p>
          )}
          {recStatus === "not_configured" && (
            <p className="text-sm text-[var(--color-text)]">
              The AI assistant is not set up on this server. Add <code>GROQ_API_KEY</code>{" "}
              to enable it.
            </p>
          )}
          {(recStatus === "error" || recStatus === "unavailable") && (
            <p className="text-sm text-[var(--color-primary-dark)]" role="status">
              {recMessage ?? "The AI summary could not be generated."}
              {recMessage && /unaffected/i.test(recMessage) ? "" : " The comparison above is unaffected."}
            </p>
          )}
          {recStatus === "done" && recommendation && (
            <div className="flex flex-col gap-3" data-testid="ai-recommendation">
              {!recommendation.bestMatch ? (
                <p className="text-sm text-[var(--color-text)]">
                  The reviews do not clearly favor one of these products on your priorities.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {[
                    { label: "Better fit for your priorities", answer: recommendation.bestMatch },
                    { label: "Why you might pick the other", answer: recommendation.alternative },
                    { label: "Main trade-off", answer: recommendation.mostImportantTradeoff },
                  ]
                    .filter((row): row is { label: string; answer: CompareAnswerLine } => row.answer !== null)
                    .map((row) => (
                      <li key={row.label} className="text-sm text-[var(--color-text-muted)]">
                        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                          {row.label}
                        </span>
                        <p className="text-[var(--color-text)]">
                          <span className="font-medium">{shortProductName(row.answer.product.name)}:</span>{" "}
                          {row.answer.line}
                        </p>
                      </li>
                    ))}
                </ul>
              )}
              {recommendation.whenItDepends && (
                <p className="text-sm text-[var(--color-text)]">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                    It depends
                  </span>
                  <br />
                  {recommendation.whenItDepends}
                </p>
              )}
              {recommendation.evidenceGaps.length > 0 && (
                <ul className="text-xs text-[var(--color-text-muted)] flex flex-col gap-0.5">
                  {recommendation.evidenceGaps.map((gap) => (
                    <li key={gap}>Evidence gap: {gap}</li>
                  ))}
                </ul>
              )}
              {recommendation.evidenceLimited && recommendation.bestMatch && (
                <p className="text-xs text-[var(--color-text-muted)]">
                  Evidence for this is thinner than usual; take it as a starting point, not the final word.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
