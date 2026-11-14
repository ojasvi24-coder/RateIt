import { prisma, inBatches } from "@/lib/db";
import { countDistinctSubstantive } from "@/lib/catalog/reviewSubstance";
import { looksLikePlaceholderUrl } from "@/lib/catalog/imageRules";

/**
 * Recomputes the stored fields the shared eligibility gate reads
 * (lib/matching/eligibility.ts):
 *   - Product.qualifyingReviewCount: distinct, substantive reviews on file, from every
 *     source (a review counts once no matter which dataset it came from).
 *   - ProductImage.broken for URLs that are obviously a placeholder (offline check only;
 *     the network check lives in scripts/check-product-images.ts).
 *
 * Call it after anything that adds or removes reviews or images: the importers, a manual
 * repair, an admin edit. It is idempotent and safe to run on the whole catalog.
 */

export interface RefreshSummary {
  productsChecked: number;
  productsChanged: number;
  placeholderImagesFlagged: number;
}

export async function refreshProductEligibility(options: { productIds?: string[] } = {}): Promise<RefreshSummary> {
  const ids =
    options.productIds ?? (await prisma.product.findMany({ select: { id: true } })).map((p) => p.id);

  const current = new Map<string, number>();
  for (const row of await inBatches(ids, (chunk) =>
    prisma.product.findMany({ where: { id: { in: chunk } }, select: { id: true, qualifyingReviewCount: true } }),
  )) {
    current.set(row.id, row.qualifyingReviewCount);
  }

  const newCounts = new Map<string, number>();
  const BATCH = 100;
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH);
    const reviews = await prisma.review.findMany({
      where: { productId: { in: chunk }, status: "published" },
      select: { productId: true, text: true },
    });
    const byProduct = new Map<string, { text: string }[]>();
    for (const r of reviews) {
      const list = byProduct.get(r.productId);
      if (list) list.push(r);
      else byProduct.set(r.productId, [r]);
    }
    for (const id of chunk) newCounts.set(id, countDistinctSubstantive(byProduct.get(id) ?? []));
  }

  // One updateMany per distinct new count, instead of one update per product.
  const idsByCount = new Map<number, string[]>();
  let productsChanged = 0;
  for (const id of ids) {
    const next = newCounts.get(id) ?? 0;
    if (current.get(id) === next) continue;
    productsChanged++;
    const list = idsByCount.get(next);
    if (list) list.push(id);
    else idsByCount.set(next, [id]);
  }
  const now = new Date();
  for (const [count, countIds] of idsByCount) {
    for (let i = 0; i < countIds.length; i += 400) {
      await prisma.product.updateMany({
        where: { id: { in: countIds.slice(i, i + 400) } },
        data: { qualifyingReviewCount: count, eligibilityCheckedAt: now },
      });
    }
  }

  const images = await inBatches(ids, (chunk) =>
    prisma.productImage.findMany({
      where: { productId: { in: chunk }, broken: false },
      select: { id: true, url: true },
    }),
  );
  const placeholderIds = images.filter((img) => looksLikePlaceholderUrl(img.url)).map((img) => img.id);
  for (let i = 0; i < placeholderIds.length; i += 400) {
    await prisma.productImage.updateMany({
      where: { id: { in: placeholderIds.slice(i, i + 400) } },
      data: { broken: true, checkedAt: now, checkNote: "placeholder url" },
    });
  }

  return { productsChecked: ids.length, productsChanged, placeholderImagesFlagged: placeholderIds.length };
}
