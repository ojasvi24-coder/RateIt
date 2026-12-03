import { Suspense } from "react";
import { FindFlow, type FindInitial } from "@/components/find/FindFlow";
import type { PopExample } from "@/components/find/types";
import { ttlMemo } from "@/lib/cache/memo";
import { getPopulatedCategories } from "@/lib/catalogStats";
import { buildSearchSuggestions } from "@/lib/home/suggestions";
import { getHeroExamples } from "@/lib/home/heroExamples";
import { isAllowedImageUrl } from "@/lib/imageHosts";

export const dynamic = "force-dynamic";

// Categories, suggestions and the decorative examples change only when an import runs.
const loadFindData = ttlMemo(
  async () => {
    const categories = await getPopulatedCategories();
    const suggestions = await buildSearchSuggestions(categories);
    const heroes = await getHeroExamples(
      suggestions.map((s) => ({ category: s.category, priority: s.priority })),
      4,
    );
    const examples: PopExample[] = heroes.map((h) => {
      const photo = h.product.images.find((img) => img.kind === "official") ?? h.product.images[0];
      return {
        id: h.product.id,
        name: h.product.name,
        photoUrl: photo && isAllowedImageUrl(photo.url) ? photo.url : null,
        category: h.product.category,
        average: h.rating.average,
        fit: h.fit,
      };
    });
    return {
      categories,
      suggestions: suggestions.map((s) => ({ label: s.label, category: s.category, priority: s.priority })),
      examples,
    };
  },
  5 * 60 * 1000,
  () => "find",
);

/**
 * The Ask and Category flow from the 2026 design: type what you need (or pick a category), answer
 * a few one-tap questions built from the category's own priorities, then see products ranked by
 * the same review-evidence ranker as before (/api/rank). No AI is involved anywhere in this flow.
 */
export default async function FindPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (k: string) => {
    const v = params[k];
    return typeof v === "string" ? v : null;
  };
  const initial: FindInitial = {
    view: one("view"),
    q: one("q"),
    category: one("category"),
    priority: one("priority"),
    p: one("p"),
    budget: one("budget"),
    sub: one("sub") ?? one("subcategory"),
  };
  const data = await loadFindData();
  // Keyed on the link, so following a nav tab or a new link starts the flow fresh.
  const key = JSON.stringify(initial);
  return (
    <Suspense fallback={null}>
      <FindFlow key={key} initial={initial} {...data} />
    </Suspense>
  );
}
