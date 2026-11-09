import { prisma } from "@/lib/db";
import { getAllCategoryConfigs, isKnownCategory } from "@/lib/matching/categories";
import type { CategoryId, PriorityKey } from "@/lib/types";
import { CompareView } from "@/components/CompareView";

const CATEGORY_CONFIGS = Object.fromEntries(getAllCategoryConfigs().map((cfg) => [cfg.category, cfg]));
const DEFAULT_CATEGORY = getAllCategoryConfigs()[0].category;

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string; p?: string; category?: string }>;
}) {
  const { ids, p, category: categoryParam } = await searchParams;

  const requestedIds = ids?.split(",").map((s) => s.trim()) ?? [];

  let category: CategoryId;
  if (categoryParam && isKnownCategory(categoryParam)) {
    category = categoryParam;
  } else if (requestedIds[0]) {
    const firstProduct = await prisma.product.findUnique({ where: { slug: requestedIds[0] } });
    category = firstProduct && isKnownCategory(firstProduct.category) ? firstProduct.category : DEFAULT_CATEGORY;
  } else {
    category = DEFAULT_CATEGORY;
  }

  const categoryConfig = CATEGORY_CONFIGS[category];
  const categoryProducts = await prisma.product.findMany({
    where: { category, status: "published" },
    select: { slug: true },
    orderBy: { name: "asc" },
  });
  const categoryProductSlugs = new Set(categoryProducts.map((p2) => p2.slug));
  const validRequestedIds = requestedIds.filter((id) => categoryProductSlugs.has(id));
  const initialIds =
    validRequestedIds.length > 0 ? validRequestedIds.slice(0, 3) : categoryProducts.slice(0, 2).map((p2) => p2.slug);

  const allPriorityKeys = categoryConfig.priorities.map((pr) => pr.key);
  const parsedPriorities = p
    ?.split(",")
    .map((s) => s.trim())
    .filter((s): s is PriorityKey => allPriorityKeys.includes(s));
  const defaultPriorities = categoryConfig.priorities.slice(0, 3).map((pr) => pr.key);
  const initialPriorities = parsedPriorities && parsedPriorities.length > 0 ? parsedPriorities : defaultPriorities;

  return <CompareView initialCategory={category} initialIds={initialIds} initialPriorities={initialPriorities} />;
}
