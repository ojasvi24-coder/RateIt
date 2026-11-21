import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/db";
import { Prisma } from "../lib/generated/prisma/client";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { isSubstantiveReview, whyInsubstantial } from "../lib/catalog/reviewSubstance";
import { parseCsv, toCsv } from "../lib/catalog/csv";

/**
 * The monthly hand-check: are the code's "detailed review" decisions the same as yours?
 *
 *   npm run catalog:quality-sample                          writes 30 random reviews to .cache/quality-sample.csv
 *   npm run catalog:quality-sample -- --n 50                a different number
 *   npm run catalog:quality-sample -- --score .cache/quality-sample.csv   compares your answers with the code's
 *
 * Open the CSV, read each review, and put y (a detailed, useful review) or n in the you_say column.
 * The code's verdict is hidden from you in the file on purpose, in a separate column far to the
 * right, so it does not sway you. Scoring prints agreement and lists every disagreement: a "code
 * says detailed, you say not" row means the rule is too generous, the other way means it is too
 * strict. One small read of random reviews; nothing is changed.
 */

const OUT = path.join(".cache", "quality-sample.csv");

async function sample(count: number): Promise<void> {
  const products = await prisma.product.findMany({ where: customerFacingWhere(), select: { id: true } });
  const rows = await prisma.$queryRaw<{ id: string; text: string }[]>(Prisma.sql`
    select id, text from "Review"
    where "productId" = any(${products.map((p) => p.id)}::text[]) and status = 'published'
    order by random() limit ${count}`);
  const table = [["id", "you_say", "review_text", "code_says", "code_reason"]];
  for (const r of rows) {
    table.push([r.id, "", r.text.trim(), isSubstantiveReview(r.text) ? "y" : "n", whyInsubstantial(r.text) ?? ""]);
  }
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, toCsv(table), "utf8");
  console.error(`Wrote ${rows.length} reviews to ${OUT}. Put y or n in the you_say column, save, then run with --score ${OUT}`);
}

function score(file: string): void {
  const [header, ...rows] = parseCsv(readFileSync(file, "utf8"));
  const col = (name: string) => header.indexOf(name);
  const [iId, iYou, iText, iCode, iReason] = ["id", "you_say", "review_text", "code_says", "code_reason"].map(col);
  let both = 0;
  const disagreements: { id: string; code: string; you: string; reason: string; text: string }[] = [];
  let answered = 0;
  let codeYesYouYes = 0, codeYesYouNo = 0, codeNoYouYes = 0, codeNoYouNo = 0;
  for (const row of rows) {
    const you = (row[iYou] ?? "").trim().toLowerCase();
    if (you !== "y" && you !== "n") continue;
    answered++;
    const code = (row[iCode] ?? "").trim().toLowerCase();
    if (code === "y" && you === "y") codeYesYouYes++;
    else if (code === "y" && you === "n") codeYesYouNo++;
    else if (code === "n" && you === "y") codeNoYouYes++;
    else codeNoYouNo++;
    if (code === you) both++;
    else disagreements.push({ id: row[iId], code, you, reason: row[iReason] ?? "", text: (row[iText] ?? "").replace(/\s+/g, " ").slice(0, 160) });
  }
  if (answered === 0) {
    console.error("No y or n answers found in the you_say column yet.");
    return;
  }
  const precision = codeYesYouYes + codeYesYouNo === 0 ? null : codeYesYouYes / (codeYesYouYes + codeYesYouNo);
  const recall = codeYesYouYes + codeNoYouYes === 0 ? null : codeYesYouYes / (codeYesYouYes + codeNoYouYes);
  const fmt = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);
  console.error(`Answered ${answered} reviews. You and the code agree on ${both} (${Math.round((both / answered) * 100)}%).`);
  console.error(`When the code says "detailed", you agree ${fmt(precision)} of the time (too generous if low).`);
  console.error(`Of the reviews you call detailed, the code finds ${fmt(recall)} (too strict if low).`);
  console.error(`Counts: both y ${codeYesYouYes}, code y / you n ${codeYesYouNo}, code n / you y ${codeNoYouYes}, both n ${codeNoYouNo}`);
  if (disagreements.length > 0) {
    console.error("\nDisagreements:");
    for (const d of disagreements) console.error(`  [${d.id}] code=${d.code} you=${d.you}${d.reason ? ` (${d.reason})` : ""}: ${d.text}`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const scoreIndex = args.indexOf("--score");
  if (scoreIndex >= 0) {
    score(args[scoreIndex + 1] ?? OUT);
    return;
  }
  const nIndex = args.indexOf("--n");
  const n = nIndex >= 0 && Number.isInteger(Number(args[nIndex + 1])) ? Math.max(5, Math.min(200, Number(args[nIndex + 1]))) : 30;
  await sample(n);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
