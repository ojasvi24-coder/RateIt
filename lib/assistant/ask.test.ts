import { describe, expect, it } from "vitest";
import {
  ASK_PROMPT_VERSION,
  MAX_QUESTION_CHARS,
  buildAskSystemPrompt,
  buildAskUserMessage,
  defaultQuestions,
} from "./askPrompts";
import { answerCacheKey, clearLocalAnswerCache, expireProductAnswers, normalizeQuestion, readAnswer, writeAnswer } from "@/lib/cache/answerCache";
import { attributesForQuestion, validateAskRequest } from "./productAsk";

describe("defaultQuestions", () => {
  const topics = [{ key: "battery", label: "Battery life", mentions: 7 }];

  it("adds a topic question only for a topic the reviews cover", () => {
    const withTopic = defaultQuestions(1, topics);
    expect(withTopic.map((q) => q.kind)).toEqual(["worth_it", "trade_off", "category"]);
    expect(withTopic[0].text).toBe("Is this worth it for my budget?");
    expect(withTopic[1].text).toBe("What's the biggest trade-off?");
    expect(withTopic[2].text).toBe("What do reviewers say about battery life?");
  });

  it("leaves the topic question out when no topic has enough reviews", () => {
    expect(defaultQuestions(1, []).map((q) => q.kind)).toEqual(["worth_it", "trade_off"]);
    expect(defaultQuestions(1).map((q) => q.kind)).toEqual(["worth_it", "trade_off"]);
  });

  it("offers the comparison question first when products are selected for comparison", () => {
    const compare = defaultQuestions(2, topics);
    expect(compare[0]).toMatchObject({ kind: "which_fits", text: "Which one fits my priorities better?" });
  });
});

describe("prompts", () => {
  it("asks for at most three short lines, answer first, with attribution and evidence gaps", () => {
    for (const kind of ["worth_it", "trade_off", "category", "which_fits"] as const) {
      const prompt = buildAskSystemPrompt(kind);
      expect(prompt).toMatch(/at most three short lines/);
      expect(prompt).toMatch(/direct answer first/i);
      expect(prompt).toMatch(/Attribute every subjective finding to reviewers/);
      expect(prompt).toMatch(/evidenceGap/);
      expect(prompt).toMatch(/only from CATALOG FACTS/);
      expect(prompt).not.toContain("—");
    }
    expect(buildAskSystemPrompt("which_fits")).toMatch(/strongest reason to choose the OTHER product/);
    expect(buildAskSystemPrompt("worth_it")).toMatch(/budget/);
  });

  it("puts prices and specs in from catalog fields and states coverage gaps", () => {
    const message = buildAskUserMessage({
      question: "Is this worth it for my budget?",
      budgetCents: 5000,
      priorityLabels: ["Battery"],
      products: [
        {
          slug: "p1",
          name: "Test Phone",
          brand: "Acme",
          priceText: "$49.99 (Listed price (Sep 2023))",
          specs: { "Item model number": "T-1" },
          reviewCount: 12,
          coverage: "Battery: no review mentions it",
          excerpts: [{ id: "r1", stars: "4 of 5 stars", verified: true, text: "Lasted two days." }],
        },
      ],
    });
    expect(message).toContain("Shopper budget: $50.00");
    expect(message).toContain("Price: $49.99 (Listed price (Sep 2023))");
    expect(message).toContain("Item model number: T-1");
    expect(message).toContain("Battery: no review mentions it");
    expect(message).toContain("[r1] (4 of 5 stars, verified purchase)");
  });
});

describe("validateAskRequest", () => {
  const base = { slugs: ["a"], kind: "worth_it", question: "Is this worth it?", priorities: ["price"], budgetCents: null, reviewVersions: { a: 2 } };

  it("accepts a good request", () => {
    expect(validateAskRequest(base)).toMatchObject({ ok: true, value: { slugs: ["a"], kind: "worth_it", reviewVersions: { a: 2 } } });
  });
  it("rejects bad input", () => {
    expect(validateAskRequest({ ...base, slugs: [] }).ok).toBe(false);
    expect(validateAskRequest({ ...base, slugs: ["a", "b", "c", "d"] }).ok).toBe(false);
    expect(validateAskRequest({ ...base, question: "x".repeat(MAX_QUESTION_CHARS + 1) }).ok).toBe(false);
    expect(validateAskRequest({ ...base, kind: "nope" }).ok).toBe(false);
    expect(validateAskRequest({ ...base, kind: "which_fits" }).ok).toBe(false);
    expect(validateAskRequest({ ...base, budgetCents: -5 }).ok).toBe(false);
    expect(validateAskRequest({ ...base, priorities: ["a", "b", "c", "d", "e", "f"] }).ok).toBe(false);
  });
});

describe("attributesForQuestion", () => {
  it("finds the attribute a free-form question is about from the category's own priority words", () => {
    expect(attributesForQuestion("How long does the battery last in everyday use?", "electronics")).toContain("battery");
    expect(attributesForQuestion("Is the screen sharp?", "electronics").length).toBeGreaterThan(0);
    expect(attributesForQuestion("anything", "not_a_category")).toEqual([]);
  });
});

describe("answer cache key", () => {
  const parts = { slugs: ["b", "a"], question: "Is this worth it for my budget?", priorities: ["price", "battery"], budgetCents: 5000, promptVersion: ASK_PROMPT_VERSION, reviewVersions: { a: 1, b: 4 } };

  it("ignores order, casing and punctuation, but not any real input", () => {
    const key = answerCacheKey(parts);
    expect(answerCacheKey({ ...parts, slugs: ["a", "b"], priorities: ["battery", "price"], question: "  is THIS worth it, for my budget " })).toBe(key);
    expect(normalizeQuestion("What's the biggest trade-off?")).toBe("what s the biggest trade off");
    expect(answerCacheKey({ ...parts, budgetCents: 6000 })).not.toBe(key);
    expect(answerCacheKey({ ...parts, priorities: ["price"] })).not.toBe(key);
    expect(answerCacheKey({ ...parts, promptVersion: "some-other-version" })).not.toBe(key);
    expect(answerCacheKey({ ...parts, slugs: ["a", "c"] })).not.toBe(key);
  });

  it("changes when ONE product's review-data version changes, so only its answers miss", () => {
    const before = answerCacheKey(parts);
    expect(answerCacheKey({ ...parts, reviewVersions: { a: 2, b: 4 } })).not.toBe(before);
    const unrelated = answerCacheKey({ ...parts, slugs: ["c"], reviewVersions: { c: 0 } });
    expect(answerCacheKey({ ...parts, slugs: ["c"], reviewVersions: { c: 0, a: 9 } })).toBe(unrelated);
  });
});

describe("answer cache storage", () => {
  it("returns a stored answer, and expires exactly the answers tagged with a product", async () => {
    clearLocalAnswerCache();
    await writeAnswer("k1", { text: "about product a" }, ["a"]);
    await writeAnswer("k2", { text: "about product b" }, ["b"]);
    expect(await readAnswer("k1")).toEqual({ text: "about product a" });
    await expireProductAnswers("a");
    expect(await readAnswer("k1")).toBeNull();
    expect(await readAnswer("k2")).toEqual({ text: "about product b" });
  });
});
