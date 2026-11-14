import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/db";
import { COMMUNITY_SOURCE_PROVIDER } from "../lib/community/validation";

/**
 * Exports every published community review as extra evaluation and labeling data for the
 * priority ranker (npm run ranker:train). One bounded query. The file holds the review text,
 * stars, category and the attribute mentions RateIt extracted. It never holds a name, email,
 * account id or author key. The review form tells writers their review is used this way.
 *
 *   npm run community:export
 *
 * What this is not: the hosted language model is not fine-tuned on these reviews. They reach the
 * assistant only as review excerpts it is shown when a shopper asks about that product, exactly
 * like every other review.
 */

async function main(): Promise<void> {
  const rows = await prisma.review.findMany({
    where: { sourceProvider: COMMUNITY_SOURCE_PROVIDER, status: "published" },
    select: {
      rating: true,
      text: true,
      publishedAt: true,
      product: { select: { slug: true, category: true } },
      attributeMentions: { select: { attribute: true, polarity: true } },
    },
    orderBy: { publishedAt: "asc" },
    take: 5000,
  });
  const lines = rows.map((r) =>
    JSON.stringify({
      productSlug: r.product.slug,
      category: r.product.category,
      rating: r.rating,
      text: r.text,
      mentions: r.attributeMentions,
      publishedAt: r.publishedAt?.toISOString() ?? null,
    }),
  );
  const out = path.join(".cache", "community-training.jsonl");
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, lines.join("\n") + (lines.length ? "\n" : ""), "utf8");
  console.error(`Exported ${lines.length} community review(s) to ${out}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
