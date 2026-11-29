import type { AggregateRating, CategoryId, FitLabel, Insight, PriorityKey, Product } from "@/lib/types";

export interface CategoryOption {
  category: CategoryId;
  label: string;
  count: number;
}

export interface TrySuggestion {
  label: string;
  category: CategoryId;
  priority: PriorityKey;
}

/** A real product shown as a small decorative card on the Ask screen. */
export interface PopExample {
  id: string;
  name: string;
  photoUrl: string | null;
  category: CategoryId;
  average: number | null;
  fit: FitLabel;
}

export type Explanation = { text: string; kind: "strength" | "tradeoff"; attribute: string };
export type ResultRow = { productId: string; insight: Insight; explanations: Explanation[] };
export type RankerName = "trained" | "baseline";
export type CatalogRow = { product: Product; rating: AggregateRating };

export type BudgetKey = "any" | "25" | "50" | "100" | "250";

export const BUDGETS: { key: BudgetKey; label: string; cents: number | null }[] = [
  { key: "25", label: "Under $25", cents: 2500 },
  { key: "50", label: "Under $50", cents: 5000 },
  { key: "100", label: "Under $100", cents: 10000 },
  { key: "250", label: "Under $250", cents: 25000 },
  { key: "any", label: "Doesn’t matter", cents: null },
];

/** The shopper's answers. Everything is optional: any question can be skipped. */
export interface Answers {
  subcategoryKey?: string | null;
  first?: PriorityKey | null;
  second?: PriorityKey | null;
  budget?: BudgetKey;
}
