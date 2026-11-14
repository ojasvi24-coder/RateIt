import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Counts the SQL statements one unit of work sends to the database, so Neon usage can be
 * measured instead of guessed. lib/db.ts reports every statement on every pooled connection
 * to countQuery(); anything run inside measureQueries() is counted separately from other
 * concurrent work. Counting is a single integer increment, so it is always on.
 *
 * Used by scripts/measure-neon-queries.ts and by the X-DB-Queries response header on the
 * routes that matter for the Neon budget.
 */

interface Counter {
  statements: number;
}

const storage = new AsyncLocalStorage<Counter>();

export function countQuery(): void {
  const counter = storage.getStore();
  if (counter) counter.statements++;
}

/** Runs `fn` and returns its result with the number of SQL statements it sent. Includes the
 * BEGIN and COMMIT of any transaction, since each is a round trip to the database. */
export async function measureQueries<T>(fn: () => Promise<T>): Promise<{ result: T; statements: number }> {
  const counter: Counter = { statements: 0 };
  const result = await storage.run(counter, fn);
  return { result, statements: counter.statements };
}
