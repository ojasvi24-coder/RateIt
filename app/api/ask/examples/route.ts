import { NextResponse } from "next/server";
import { ttlMemo } from "@/lib/cache/memo";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { EXAMPLE_CANDIDATES, pickExamples } from "@/lib/assistant/exampleQuestions";

export const runtime = "nodejs";

/** Kept for ten minutes per server instance, like the category index it reads. */
const loadExamples = ttlMemo(
  async () => {
    const categories = [...new Set(EXAMPLE_CANDIDATES.map((c) => c.category))];
    const entries = await Promise.all(categories.map(async (category) => [category, (await getCategoryIndex(category)).products] as const));
    return pickExamples(Object.fromEntries(entries));
  },
  10 * 60 * 1000,
  () => "examples",
);

/** GET: example questions for Ask RateIt that the stored reviews can answer. */
export async function GET() {
  return NextResponse.json({ examples: await loadExamples() }, { headers: { "Cache-Control": "public, max-age=300" } });
}
