import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseCsv } from "../lib/catalog/csv";
import { buildCheckPrompt } from "../lib/catalog/checkPrompt";

/**
 * Writes the full prompt for your browser assistant, with the rows from the current price sheet
 * already inside, to .cache/check-prompt.txt. Open the file, copy everything, and paste it into
 * Claude in Chrome on amazon.com.
 *
 *   npm run catalog:check-prompt                      uses .cache/price-sheet.csv
 *   npm run catalog:check-prompt -- --sheet <file>    a different sheet
 *
 * No database read and nothing is changed. `npm run catalog:price-sheet` also writes this file
 * whenever it makes a new sheet, so the two always match. Results come back keyed by the row
 * number, so do not make a new sheet until you have applied the results (catalog:apply-checks).
 */

const OUT = path.join(".cache", "check-prompt.txt");

const sheetIndex = process.argv.indexOf("--sheet");
const sheet = sheetIndex >= 0 ? process.argv[sheetIndex + 1] : path.join(".cache", "price-sheet.csv");
const [header, ...rows] = parseCsv(readFileSync(sheet, "utf8"));
const [nameCol, linkCol] = [header.indexOf("name"), header.indexOf("amazon_link")];
if (nameCol < 0 || linkCol < 0) throw new Error(`${sheet} needs name and amazon_link columns.`);

const promptRows = rows.map((r, i) => ({ n: i + 1, name: r[nameCol] ?? "", link: r[linkCol] ?? "" })).filter((r) => r.link);
writeFileSync(OUT, buildCheckPrompt(promptRows), "utf8");
console.error(`Wrote the prompt with ${promptRows.length} rows to ${OUT}. Copy it all into Claude in Chrome on amazon.com.`);
