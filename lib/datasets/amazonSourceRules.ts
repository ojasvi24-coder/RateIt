import { prisma } from "@/lib/db";

/**
 * Creates the SourceRule row for Amazon Reviews 2023 if it does not exist (a fresh database
 * only has the seed's rules). Never changes an existing row, so a rule an operator has turned
 * off stays off. Same position as always (see DECISIONS.md): the dataset names no data
 * licence anywhere, so it is treated as local, non-commercial development use only. Flip the
 * three booleans to false before any public or commercial deployment.
 */
export async function ensureAmazon2023SourceRule(): Promise<void> {
  await prisma.sourceRule.upsert({
    where: { provider: "amazon_reviews_2023" },
    create: {
      provider: "amazon_reviews_2023",
      storageAllowed: true,
      displayAllowed: true,
      aiProcessingAllowed: true,
      retentionNote:
        "Local, non-commercial class-project dev import only. No formal data license exists for Amazon Reviews 2023 (McAuley-Lab); treated the same as this project's other not-fully-rights-clear sources, acceptable for non-commercial demo use only. See DECISIONS.md.",
      refreshNote:
        "Streams review_categories/<Category>.jsonl.gz and meta_categories/meta_<Category>.jsonl.gz from mcauleylab.ucsd.edu, joined by parent_asin; deduped by external review id, content hash and normalized text.",
      deletionNote:
        "To remove: set all three SourceRule booleans to false, then delete Review rows where sourceProvider='amazon_reviews_2023' and any Product rows only reachable via their 'asin' identifiers from this source.",
    },
    update: {},
  });
}
