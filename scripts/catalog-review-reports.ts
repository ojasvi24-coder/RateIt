import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { prisma } from "../lib/db";
import { moderateCommunityReview } from "../lib/community/service";

/**
 * Reviews "Report this review" reports on community reviews. A report hides nothing by itself;
 * you read the review and decide.
 *
 *   npm run catalog:review-reports                          list reported reviews, most reports first
 *   npm run catalog:review-reports -- --hide-at 2 --apply   hide reviews with 2 or more reports
 *   npm run catalog:review-reports -- --hide <review id> --apply   hide one review you have read
 *   npm run catalog:review-reports -- --clear <review id> --apply  delete the reports for a review
 *
 * Hiding goes through the same moderation code as the admin page: the review leaves every read
 * path, the product's count of detailed reviews is recomputed, and summaries and answers for that
 * product refresh. It can be undone from the admin page. Reading is one grouped query.
 */

const KIND = "review-report";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const valueAfter = (flag: string) => args[args.indexOf(flag) + 1];

  if (args.includes("--clear")) {
    const id = valueAfter("--clear");
    const count = await prisma.feedbackSubmission.count({ where: { whereYouResearched: KIND, whatYouBought: id } });
    console.error(`${count} report(s) for ${id}`);
    if (apply && count > 0) console.error(`Deleted ${(await prisma.feedbackSubmission.deleteMany({ where: { whereYouResearched: KIND, whatYouBought: id } })).count}.`);
    else if (!apply) console.error("Dry run. Add --apply to delete them.");
    return;
  }

  if (args.includes("--hide")) {
    const id = valueAfter("--hide");
    if (!apply) {
      console.error(`Would hide review ${id}. Add --apply to do it.`);
      return;
    }
    const result = await moderateCommunityReview(id, "hide");
    console.error(result.ok ? `Hidden review ${id}.` : `Could not hide ${id}: ${result.error}`);
    return;
  }

  const reports = await prisma.feedbackSubmission.findMany({
    where: { whereYouResearched: KIND },
    select: { whatYouBought: true, whatWasConfusing: true },
  });
  if (reports.length === 0) {
    console.error("No review reports.");
    return;
  }
  const byReview = new Map<string, string[]>();
  for (const r of reports) byReview.set(r.whatYouBought, [...(byReview.get(r.whatYouBought) ?? []), r.whatWasConfusing]);

  const reviews = await prisma.review.findMany({
    where: { id: { in: [...byReview.keys()] } },
    select: { id: true, text: true, status: true, authorName: true, product: { select: { name: true } } },
  });
  const known = new Map(reviews.map((r) => [r.id, r]));
  const ordered = [...byReview.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [id, reasons] of ordered) {
    const review = known.get(id);
    const counts = Object.entries(reasons.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r]: (acc[r] ?? 0) + 1 }), {})).map(([r, n]) => `${r} x${n}`).join(", ");
    console.error(`${String(reasons.length).padStart(3)} report(s) [${id}] ${review ? review.status : "(review not found)"}  ${counts}`);
    if (review) console.error(`      ${review.product.name.slice(0, 60)} | ${review.authorName ?? "Anonymous"}: ${review.text.replace(/\s+/g, " ").slice(0, 140)}`);
  }

  const hideAt = Number(valueAfter("--hide-at"));
  if (!Number.isInteger(hideAt) || hideAt < 1) {
    console.error("\nAdd --hide-at N (and --apply) to hide reviews with N or more reports, or --hide <id> for one review.");
    return;
  }
  const targets = ordered.filter(([id, reasons]) => reasons.length >= hideAt && known.get(id)?.status === "published").map(([id]) => id);
  console.error(`\n${targets.length} published review(s) have ${hideAt} or more reports.`);
  if (targets.length === 0) return;
  if (!apply) {
    console.error("Dry run. Add --apply to hide them.");
    return;
  }
  for (const id of targets) {
    const result = await moderateCommunityReview(id, "hide");
    console.error(result.ok ? `  hidden ${id}` : `  could not hide ${id}: ${result.error}`);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
