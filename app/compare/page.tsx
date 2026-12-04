import { prisma } from "@/lib/db";
import { getAllCategoryConfigs, isKnownCategory } from "@/lib/matching/categories";
import { getPopulatedCategoriesCached } from "@/lib/catalogStats";
import type { CategoryId, PriorityKey } from "@/lib/types";
import { CompareView } from "@/components/CompareView";

const CATEGORY_CONFIGS = Object.fromEntries(getAllCategoryConfigs().map((cfg) => [cfg.category, cfg]));

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string; p?: string; category?: string }>;
}) {
  const { ids, p, category: categoryParam } = await searchParams;

  const requestedIds = ids?.split(",").map((s) => s.trim()) ?? [];
  const populated = await getPopulatedCategoriesCached();
  const defaultCategory = populated[0]?.category ?? getAllCategoryConfigs()[0].category;

  let category: CategoryId;
  if (categoryParam && isKnownCategory(categoryParam)) {
    category = categoryParam;
  } else if (requestedIds[0]) {
    // The category is read from the first linked product even when that product is no
    // longer comparable, so a stale link still opens in the right category.
    const firstProduct = await prisma.product.findUnique({ where: { slug: requestedIds[0] }, select: { category: true } });
    category =
      firstProduct && isKnownCategory(firstProduct.category) && populated.some((c) => c.category === firstProduct.category)
        ? firstProduct.category
        : defaultCategory;
  } else {
    category = defaultCategory;
  }

  const categoryConfig = CATEGORY_CONFIGS[category];
  // Linked ids are passed through as they are. CompareView asks /api/compare/check which of
  // them can no longer be compared and names them, instead of this page silently dropping them.
  const initialIds = requestedIds.slice(0, 4);

  const allPriorityKeys = categoryConfig.priorities.map((pr) => pr.key);
  const parsedPriorities = p
    ?.split(",")
    .map((s) => s.trim())
    .filter((s): s is PriorityKey => allPriorityKeys.includes(s));
  const defaultPriorities = categoryConfig.priorities.slice(0, 3).map((pr) => pr.key);
  const initialPriorities = parsedPriorities && parsedPriorities.length > 0 ? parsedPriorities : defaultPriorities;

  return (
    <CompareView
      initialCategory={category}
      initialIds={initialIds}
      initialPriorities={initialPriorities}
      prioritiesFromLink={Boolean(parsedPriorities && parsedPriorities.length > 0)}
    />
  );
}
