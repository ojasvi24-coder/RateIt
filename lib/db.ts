import "dotenv/config";
import { PrismaClient } from "@/lib/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { countQuery } from "@/lib/dbStats";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Neon Postgres over node-postgres (`pg`), the driver Neon recommends on Vercel's Fluid
 * compute. DATABASE_URL is Neon's POOLED connection string (host contains "-pooler"), right
 * for application traffic. Migrations use DATABASE_URL_UNPOOLED instead (prisma7.config.ts).
 *
 * The pool is created explicitly so that (a) an idle-connection failure is logged instead of
 * becoming an uncaught exception that kills the process (the importers hold a connection
 * idle for many minutes during a dataset scan), and (b) Vercel can release idle connections
 * before a function instance is suspended (attachDatabasePool is a no-op off Vercel).
 */
function createClient() {
  // Not checked here on purpose: this module is imported during `next build` (for
  // generateStaticParams), and a missing DATABASE_URL should fail the first real query
  // with a clear connection error, not the build itself.
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
  });
  // Report every statement to lib/dbStats.ts so Neon usage can be measured per request.
  pool.on("connect", (client) => {
    const original = client.query.bind(client) as (...args: unknown[]) => unknown;
    (client as unknown as { query: (...args: unknown[]) => unknown }).query = (...args: unknown[]) => {
      countQuery();
      return original(...args);
    };
  });
  pool.on("error", (error) => {
    console.error("Postgres pool: idle client error (a new connection will be opened):", error.message);
  });
  attachDatabasePool(pool);
  return new PrismaClient({ adapter: new PrismaPg(pool) });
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
