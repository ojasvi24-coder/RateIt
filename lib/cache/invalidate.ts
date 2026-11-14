import "server-only";
import { revalidatePath } from "next/cache";
import { invalidateCategoryIndex } from "@/lib/catalog/categoryIndex";
import { expireProductAnswers } from "@/lib/cache/answerCache";

/**
 * What a review write for ONE product invalidates, and nothing more:
 *  - that product's page (revalidatePath),
 *  - the in-memory evidence index of that product's category (the next ranking rebuilds it),
 *  - cached AI answers built from that product (by tag; their keys also carry the product's
 *    review-data version, so they are unreachable after the write regardless).
 * Its AI summary needs no explicit invalidation: it records the review-data version it was built
 * from and is regenerated on the next view when that no longer matches.
 */
export async function invalidateForProduct(slug: string, category: string): Promise<void> {
  invalidateCategoryIndex(category);
  await expireProductAnswers(slug);
  try {
    revalidatePath(`/products/${slug}`);
  } catch {
    // Not inside a request scope (scripts, tests): the version key still makes caches miss.
  }
}
