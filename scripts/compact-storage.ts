import "dotenv/config";
import { Client } from "pg";
import { prisma } from "../lib/db";
import { PUBLISHED_PAYLOAD_PLACEHOLDER } from "../lib/datasets/publish";

/**
 * Frees database storage on a plan with a size cap (Neon free: about 0.5 GB).
 *
 * Once a staged import row is live as a Review, its payloadJson is a second copy of the
 * review text. This replaces those payloads with a placeholder (the rows stay, so a re-run
 * still sees the review was already staged), then runs VACUUM FULL on the table so the
 * physical size actually shrinks (an UPDATE alone leaves the space reserved). Rows that are
 * not published yet keep their payload, since publishing needs it.
 *
 * VACUUM FULL locks the table while it runs, which is a few seconds at this size, and needs a
 * direct connection, so it uses DATABASE_URL_UNPOOLED.
 *
 *   npm run catalog:compact
 */

async function sizes(): Promise<{ database: string; staging: string; databaseBytes: number }> {
  const rows = await prisma.$queryRaw<{ d: string; s: string; b: bigint }[]>`
    select pg_size_pretty(pg_database_size(current_database())) d,
           pg_size_pretty(pg_total_relation_size('"DatasetImportRecord"')) s,
           pg_database_size(current_database()) b`;
  return { database: rows[0].d, staging: rows[0].s, databaseBytes: Number(rows[0].b) };
}

async function main(): Promise<void> {
  const before = await sizes();
  console.log(`Before: database ${before.database}, DatasetImportRecord ${before.staging}`);

  const scrubbed = await prisma.$executeRaw`
    update "DatasetImportRecord"
    set "payloadJson" = ${PUBLISHED_PAYLOAD_PLACEHOLDER}
    where "publishedReviewId" is not null and "payloadJson" <> ${PUBLISHED_PAYLOAD_PLACEHOLDER}`;
  console.log(`Scrubbed the payload of ${scrubbed} published staging rows.`);

  const connectionString = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  const client = new Client({ connectionString });
  client.on("error", (error) => console.error("vacuum connection error:", error.message));
  await client.connect();
  try {
    await client.query('VACUUM FULL "DatasetImportRecord"');
  } finally {
    await client.end();
  }

  const after = await sizes();
  console.log(`After:  database ${after.database}, DatasetImportRecord ${after.staging}`);
  console.log(`Freed about ${((before.databaseBytes - after.databaseBytes) / 1024 / 1024).toFixed(0)} MB.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
