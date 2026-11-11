import "dotenv/config";
import { createHash } from "crypto";
import { PrismaClient } from "../lib/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import productsData from "../data/products.json";
import reviewsData from "../data/reviews.json";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Point it at a Postgres database (see .env.example).");
}
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

interface SeedProduct {
  id: string;
  name: string;
  brand: string;
  priceText: string;
  storeAverageRating: number;
  storeReviewCount: number;
  summary: string;
  imageAlt: string;
  category: string;
  specs?: Record<string, string>;
}

interface SeedReview {
  id: string;
  productId: string;
  text: string;
  rating?: number;
  sourceType: string;
  sourceName: string;
  url: string;
  disclosure: string;
  reviewerContextTags: string[];
  attributeMentions: { attribute: string; polarity: string; note: string }[];
  dateText: string;
}

function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function contentHashFor(productId: string, provider: string, text: string): string {
  return createHash("sha256").update(`${productId}|${provider}|${normalizeText(text)}`).digest("hex");
}

/** Parses "3 months ago" / "1 month ago" style relative dates into an approximate Date. */
function parseRelativeDate(dateText: string): Date | undefined {
  const match = /^(\d+)\s+(day|month)s?\s+ago$/.exec(dateText.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = match[2];
  const date = new Date();
  if (unit === "day") date.setDate(date.getDate() - amount);
  else date.setMonth(date.getMonth() - amount);
  return date;
}

async function main() {
  const products = productsData as SeedProduct[];
  const reviews = reviewsData as SeedReview[];

  console.log(`Seeding ${products.length} products (dev fixture data, status=published)...`);
  for (const p of products) {
    await prisma.product.upsert({
      where: { slug: p.id },
      update: {
        category: p.category,
        name: p.name,
        brand: p.brand,
        summary: p.summary,
        priceText: p.priceText,
        specsJson: p.specs ? JSON.stringify(p.specs) : null,
        status: "published",
      },
      create: {
        slug: p.id,
        category: p.category,
        name: p.name,
        brand: p.brand,
        summary: p.summary,
        priceText: p.priceText,
        specsJson: p.specs ? JSON.stringify(p.specs) : null,
        status: "published",
      },
    });
  }

  console.log(`Seeding ${reviews.length} reviews...`);
  let created = 0;
  let skipped = 0;
  for (const r of reviews) {
    const product = await prisma.product.findUnique({ where: { slug: r.productId } });
    if (!product) {
      console.warn(`Skipping review ${r.id}: no product with slug ${r.productId}`);
      skipped++;
      continue;
    }
    const contentHash = contentHashFor(product.id, "manual_import", r.text);
    const existing = await prisma.review.findUnique({ where: { contentHash } });
    if (existing) {
      skipped++;
      continue;
    }
    await prisma.review.create({
      data: {
        productId: product.id,
        sourceProvider: "manual_import",
        sourceType: r.sourceType,
        sourceName: r.sourceName,
        sourceUrl: r.url,
        rating: r.rating,
        ratingScale: r.rating !== undefined ? 5 : undefined,
        text: r.text,
        disclosure: r.disclosure,
        reviewerContextTagsJson: JSON.stringify(r.reviewerContextTags),
        publishedAt: parseRelativeDate(r.dateText),
        contentHash,
        attributeMentions: {
          create: r.attributeMentions.map((m) => ({
            attribute: m.attribute,
            polarity: m.polarity,
            note: m.note,
          })),
        },
      },
    });
    created++;
  }

  console.log(`Done. Reviews created: ${created}, skipped (already seeded or unmatched): ${skipped}.`);

  // Per-source permission rules, consulted by the ingestion engine (storage) and the AI
  // grounding context builder (processing), not just documentation. See DECISIONS.md for
  // the honest uncertainty behind the Reddit row specifically: its commercial-use terms
  // could not be independently confirmed, only its personal/research-use terms.
  const sourceRules = [
    {
      provider: "manual_import",
      storageAllowed: true,
      displayAllowed: true,
      aiProcessingAllowed: true,
      retentionNote: "Operator-supplied data; retained until the operator removes it.",
      refreshNote: "No automatic refresh; re-run the import form to update.",
      deletionNote: "Delete via /admin or direct database access; no external deletion request applies.",
    },
    {
      provider: "reddit",
      storageAllowed: true,
      displayAllowed: true,
      aiProcessingAllowed: true,
      retentionNote:
        "Confirmed for personal/research use against Reddit's public API wiki. Commercial-use terms " +
        "could not be independently confirmed; re-verify at redditinc.com before relying on this beyond " +
        "a class project.",
      refreshNote: "Re-run the same post URL to pick up new comments; dedup makes this safe.",
      deletionNote:
        "Remove a specific review via /admin or the database if a Reddit user requests deletion of " +
        "their comment; this app has no automatic sync with Reddit deletions.",
    },
    {
      provider: "amazon",
      storageAllowed: false,
      displayAllowed: false,
      aiProcessingAllowed: false,
      retentionNote: "Not applicable: no credentials, not connected.",
      refreshNote: "Not applicable.",
      deletionNote: "Not applicable.",
    },
    {
      provider: "google",
      storageAllowed: false,
      displayAllowed: false,
      aiProcessingAllowed: false,
      retentionNote: "Not applicable: Places API cannot return product reviews regardless of credentials.",
      refreshNote: "Not applicable.",
      deletionNote: "Not applicable.",
    },
    // Streaming dataset importer sources (lib/datasets). See DECISIONS.md for the full
    // research writeup; summarized per-row in lib/datasets/sources.ts's statusNote.
    {
      provider: "amazon_dataset",
      storageAllowed: false,
      displayAllowed: false,
      aiProcessingAllowed: false,
      retentionNote: "Not applicable: no supported streaming route (loading-script dataset, no Parquet export).",
      refreshNote: "Not applicable.",
      deletionNote: "Not applicable.",
    },
    {
      provider: "yelp",
      storageAllowed: false,
      displayAllowed: false,
      aiProcessingAllowed: false,
      retentionNote: "Not applicable: no rights-clear source identified; real dataset requires Yelp's own agreement.",
      refreshNote: "Not applicable.",
      deletionNote: "Not applicable.",
    },
    {
      provider: "google_local",
      storageAllowed: false,
      displayAllowed: false,
      aiProcessingAllowed: false,
      retentionNote: "Not applicable: no verified streaming route or confirmed license.",
      refreshNote: "Not applicable.",
      deletionNote: "Not applicable.",
    },
    {
      provider: "imdb_dataset",
      storageAllowed: true,
      displayAllowed: false,
      aiProcessingAllowed: false,
      retentionNote:
        "Research/evaluation-use dataset (license unclear beyond a citation request); storage permitted " +
        "for a separate, isolated staging table (DatasetImportRecord), but never displayed on a product " +
        "page or sent to the AI assistant: this is movie sentiment data, not product reviews.",
      refreshNote: "Re-run with --resume to continue from the last streamed offset.",
      deletionNote: "Delete rows from DatasetImportRecord directly; no external deletion request applies.",
    },
    // Cloud Kaggle worker (workers/kaggle-amazon-import/). See lib/datasets/kaggleAmazon.ts
    // and DECISIONS.md for the full research writeup: the underlying official dataset this
    // kind of mirror is drawn from has a Hugging Face copy marked defunct by the data
    // provider's own decision, so this stays stricter than imdb_dataset: storage itself is
    // disabled, not just display/AI processing.
    {
      provider: "amazon_kaggle",
      storageAllowed: false,
      displayAllowed: false,
      aiProcessingAllowed: false,
      retentionNote: "Not applicable: storage disabled pending a rights-clear source; only --dry-run may run.",
      refreshNote: "Not applicable.",
      deletionNote: "Not applicable.",
    },
  ];
  for (const rule of sourceRules) {
    await prisma.sourceRule.upsert({
      where: { provider: rule.provider },
      update: rule,
      create: rule,
    });
  }
  console.log(`Seeded ${sourceRules.length} source rules.`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
