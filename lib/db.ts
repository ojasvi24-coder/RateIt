import "dotenv/config";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  // Not checked here on purpose: this module is imported during `next build` (for
  // generateStaticParams), and a missing DATABASE_URL should fail the first real query
  // with a clear connection error, not the build itself.
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter });
}

// Reuse a single client across hot reloads in dev so we do not open a new connection pool
// on every reload.
export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * Most SQL databases cap the number of bound parameters in one query (SQLite enforces this
 * tightly; Prisma reports it as error P2029). An `IN (...)` clause built from a large array,
 * which the real imported catalog now makes routine (a single category can hold 1,000+
 * products), can exceed that cap in one query. This runs `fn` once per chunk of `items` and
 * concatenates the results, so any caller building an `IN` filter from an unbounded-size
 * array stays correct regardless of how large it grows or which database is behind it.
 */
export async function inBatches<T, R>(
  items: T[],
  fn: (chunk: T[]) => Promise<R[]>,
  batchSize = 400,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    results.push(...(await fn(items.slice(i, i + batchSize))));
  }
  return results;
}
