import "dotenv/config";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  const adapter = new PrismaBetterSqlite3({
    url: process.env.DATABASE_URL ?? "file:./dev.db",
  });
  return new PrismaClient({ adapter });
}

// Reuse a single client across hot reloads in dev so we do not exhaust SQLite's file lock.
export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/**
 * SQLite caps the number of bound parameters in one query (Prisma reports this as error
 * P2029, "the query parameter limit supported by your database is exceeded"). An `IN (...)`
 * clause built from a large array, which the real imported catalog now makes routine (a
 * single category can hold 1,000+ products), can exceed that cap in one query. This runs
 * `fn` once per chunk of `items` and concatenates the results, so any caller building an
 * `IN` filter from an unbounded-size array stays correct regardless of how large it grows.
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
