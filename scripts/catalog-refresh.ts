import "dotenv/config";
import { prisma } from "../lib/db";
import { refreshProductEligibility } from "../lib/catalog/refreshEligibility";

/**
 * Recomputes every product's qualifying review count (and flags placeholder-looking image
 * URLs). Run after any manual repair or import that did not do it itself.
 *
 *   npm run catalog:refresh
 */
async function main(): Promise<void> {
  const summary = await refreshProductEligibility();
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
