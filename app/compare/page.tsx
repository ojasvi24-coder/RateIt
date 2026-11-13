import { prisma } from "@/lib/db";
import { getAllCategoryConfigs, isKnownCategory } from "@/lib/matching/categories";
import { customerFacingWhere, isCustomerFacingEligible } from "@/lib/matching/eligibility";
import { getPopulatedCategories } from "@/lib/catalogStats";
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
  const populated = await getPopulatedCategories();
  const defaultCategory = populated[0]?.category ?? getAllCategoryConfigs()[0].category;

  let category: CategoryId;
  if (categoryParam && isKnownCategory(categoryParam)) {
    category = categoryParam;
  } else if (requestedIds[0]) {
    const firstProduct = await prisma.product.findUnique({ where: { slug: requestedIds[0] }, include: { images: true } });
    const eligible = firstProduct && isCustomerFacingEligible(firstProduct);
    category = eligible && isKnownCategory(firstProduct.category) ? firstProduct.category : defaultCategory;
  } else {
    category = defaultCategory;
  }

  const categoryConfig = CATEGORY_CONFIGS[category];
  // customerFacingWhere() here is the same eligibility gate every other customer-facing
  // read path uses; without it a fictional, non-US, or draft product could be validated as
  // a legitimate id to compare, same class of gap already closed elsewhere.
  const categoryProducts = await prisma.product.findMany({
    where: { category, ...customerFacingWhere() },
    select: { slug: true },
  });
  const categoryProductSlugs = new Set(categoryProducts.map((p2) => p2.slug));
  // No arbitrary fallback pair when no ids are given: CompareView reads the shopper's own
  // shared, cross-page selection (lib/compareSelection.ts) instead, which may already have
  // products in it from browsing, or may be empty (the picker then just starts empty).
  const initialIds = requestedIds.filter((id) => categoryProductSlugs.has(id)).slice(0, 3);

  const allPriorityKeys = categoryConfig.priorities.map((pr) => pr.key);
  const parsedPriorities = p
    ?.split(",")
    .map((s) => s.trim())
    .filter((s): s is PriorityKey => allPriorityKeys.includes(s));
  const defaultPriorities = categoryConfig.priorities.slice(0, 3).map((pr) => pr.key);
  const initialPriorities = parsedPriorities && parsedPriorities.length > 0 ? parsedPriorities : defaultPriorities;

  return <CompareView initialCategory={category} initialIds={initialIds} initialPriorities={initialPriorities} />;
}
