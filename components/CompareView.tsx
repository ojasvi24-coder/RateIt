"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { getAllCategoryConfigs } from "@/lib/matching/categories";
import type { CategoryId, Insight, Product, PriorityKey } from "@/lib/types";
import { PriorityChips } from "@/components/PriorityChips";
import { FitBadge } from "@/components/FitBadge";
import { EmptyState } from "@/components/EmptyState";
import { ProductIllustration } from "@/components/illustrations/ProductIllustration";

interface CompareRecommendation {
  recommendedProductId: string;
  reasoning: string;
  tradeoffsByProduct: { productId: string; oneLineTakeaway: string }[];
  notEnoughData: boolean;
}

const CATEGORY_CONFIGS = Object.fromEntries(getAllCategoryConfigs().map((cfg) => [cfg.category, cfg]));
const MAX_COMPARE = 3;
const MAX_PRIORITIES = 3;

export function CompareView({
  initialCategory,
  initialIds,
  initialPriorities,
}: {
  initialCategory: CategoryId;
  initialIds: string[];
  initialPriorities: PriorityKey[];
}) {
  const [category, setCategory] = useState<CategoryId>(initialCategory);
  const [categoryProducts, setCategoryProducts] = useState<Product[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);
  const [priorities, setPriorities] = useState<PriorityKey[]>(initialPriorities);
  const [insights, setInsights] = useState<Record<string, Insight> | null>(null);
  const [isLoading, startTransition] = useTransition();
  const [recommendation, setRecommendation] = useState<CompareRecommendation | null>(null);
  const [recStatus, setRecStatus] = useState<"idle" | "loading" | "done" | "not_configured" | "error">("idle");

  const categoryConfig = CATEGORY_CONFIGS[category];

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/products?category=${category}`)
      .then((res) => res.json())
      .then((data: { products: { product: Product }[] }) => {
        if (cancelled) return;
        setCategoryProducts(data.products.map((row) => row.product));
      });
    return () => {
      cancelled = true;
    };
  }, [category]);

  const changeCategory = (next: CategoryId) => {
    setCategory(next);
    setSelectedIds([]);
    setPriorities(CATEGORY_CONFIGS[next].priorities.slice(0, 3).map((p) => p.key));
    setInsights(null);
  };

  const toggleProduct = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((p) => p !== id);
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, id];
    });
  };

  const togglePriority = (key: PriorityKey) => {
    setPriorities((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= MAX_PRIORITIES) return prev;
      return [...prev, key];
    });
  };

  const canCompare = selectedIds.length >= 2;

  useEffect(() => {
    if (!canCompare) return;
    let cancelled = false;
    startTransition(async () => {
      const res = await fetch("/api/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: selectedIds, priorities }),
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
  }, [selectedIds, priorities, canCompare]);

  const compareProducts = selectedIds
    .map((id) => categoryProducts.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));

  useEffect(() => {
    startTransition(() => {
      setRecommendation(null);
      setRecStatus("idle");
    });
  }, [selectedIds, priorities, startTransition]);

  const getRecommendation = async () => {
    setRecStatus("loading");
    try {
      const res = await fetch("/api/assistant/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productIds: selectedIds, priorities }),
      });
      if (res.status === 503) {
        setRecStatus("not_configured");
        return;
      }
      if (!res.ok) {
        setRecStatus("error");
        return;
      }
      const data = (await res.json()) as CompareRecommendation;
      setRecommendation(data);
      setRecStatus("done");
    } catch {
      setRecStatus("error");
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-serif-heading">Compare products</h1>
        <p className="text-sm text-[var(--color-text-muted)] mt-1">
          Choose up to {MAX_COMPARE} products and up to {MAX_PRIORITIES} priorities.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-[var(--color-text)]">Category</h2>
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

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-[var(--color-text)]">Products</h2>
        <ul className="flex flex-wrap gap-2" aria-label="Products to compare">
          {categoryProducts.map((product) => {
            const isSelected = selectedIds.includes(product.id);
            const isDisabled = !isSelected && selectedIds.length >= MAX_COMPARE;
            return (
              <li key={product.id}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  disabled={isDisabled}
                  onClick={() => toggleProduct(product.id)}
                  className={`rounded-full border px-4 py-2 text-sm font-medium ${
                    isSelected
                      ? "border-[var(--color-primary)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]"
                      : "border-[var(--color-border)] text-[var(--color-text)]"
                  } ${isDisabled ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                  {product.name}
                </button>
              </li>
            );
          })}
        </ul>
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

      {!canCompare ? (
        <EmptyState
          title="Pick at least two products"
          body="Choose two or three products above to see them side by side."
        />
      ) : isLoading || !insights ? (
        <p className="text-sm text-[var(--color-text-muted)]">Comparing...</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm min-w-[480px]">
            <thead>
              <tr className="sticky top-0 bg-[var(--color-bg)]">
                <th scope="col" className="text-left p-2 border-b border-[var(--color-border)]">
                  Priority
                </th>
                {compareProducts.map((product) => (
                  <th
                    key={product.id}
                    scope="col"
                    className={`text-left p-3 border-b align-top ${
                      recommendation?.recommendedProductId === product.id
                        ? "border-[var(--color-primary)] bg-[var(--color-primary-bg)]"
                        : "border-[var(--color-border)]"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <ProductIllustration category={product.category} className="w-10 h-10 shrink-0" />
                      <div>
                        <Link href={`/products/${product.id}?p=${priorities.join(",")}`} className="underline">
                          {product.name}
                        </Link>
                        <p className="text-xs font-normal text-[var(--color-text-muted)]">
                          {product.priceText ?? "Price not stated"}
                        </p>
                      </div>
                    </div>
                    {recommendation?.recommendedProductId === product.id && (
                      <span className="chip mt-2 border-[var(--color-primary)] text-[var(--color-primary-dark)] bg-[var(--color-bg-raised)]">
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
                return (
                  <tr key={priorityKey}>
                    <th scope="row" className="text-left p-2 border-b border-[var(--color-border)] font-medium">
                      {def?.label ?? priorityKey}
                    </th>
                    {compareProducts.map((product) => {
                      const insight = insights[product.id];
                      const fit = [...(insight?.goodFit ?? []), ...(insight?.tradeOffs ?? [])].find(
                        (f) => f.priorityKey === priorityKey,
                      );
                      const notStated = insight?.notStated.find((n) => n.attribute === def?.attribute);
                      return (
                        <td key={product.id} className="p-2 border-b border-[var(--color-border)] align-top">
                          {fit ? (
                            <div className="flex flex-col gap-1">
                              <FitBadge label={fit.label} />
                              <p className="text-xs text-[var(--color-text-muted)]">
                                {fit.supportingReviewIds.length} reviews
                              </p>
                            </div>
                          ) : notStated ? (
                            <div className="flex flex-col gap-1">
                              <FitBadge label="not_enough_reviews" />
                              <p className="text-xs text-[var(--color-text-muted)]">Not stated</p>
                            </div>
                          ) : (
                            <span className="text-xs text-[var(--color-text-muted)]">Not stated</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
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
                className="rounded-full bg-[var(--color-primary-dark)] text-white px-4 py-2 text-sm font-medium"
              >
                {recommendation ? "Ask again" : "Get AI recommendation"}
              </button>
            )}
          </div>
          <p className="text-xs text-[var(--color-text-muted)]">
            Uses Claude (Anthropic) to read only the reviews shown above for these products.
            This is a real, metered API call, run only when you click the button.
          </p>
          {recStatus === "loading" && (
            <p className="text-sm text-[var(--color-text-muted)]">Thinking...</p>
          )}
          {recStatus === "not_configured" && (
            <p className="text-sm text-[var(--color-text)]">
              The AI assistant is not set up on this server. Add <code>ANTHROPIC_API_KEY</code>{" "}
              to enable it.
            </p>
          )}
          {recStatus === "error" && (
            <p className="text-sm text-[var(--color-primary-dark)]">
              Could not generate a recommendation. Try again.
            </p>
          )}
          {recStatus === "done" && recommendation && (
            <div className="flex flex-col gap-3">
              {recommendation.notEnoughData ? (
                <p className="text-sm text-[var(--color-text)]">
                  Not enough reviews on these priorities to recommend confidently yet.
                </p>
              ) : (
                <p className="text-sm text-[var(--color-text)]">{recommendation.reasoning}</p>
              )}
              <ul className="flex flex-col gap-1.5">
                {recommendation.tradeoffsByProduct.map((t) => {
                  const product = compareProducts.find((p) => p.id === t.productId);
                  return (
                    <li key={t.productId} className="text-sm text-[var(--color-text-muted)]">
                      <span className="font-medium text-[var(--color-text)]">
                        {product?.name ?? t.productId}:
                      </span>{" "}
                      {t.oneLineTakeaway}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
