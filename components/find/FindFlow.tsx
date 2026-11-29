"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import { matchQuery } from "@/lib/matching/queryMatch";
import type { CategoryId, PriorityKey } from "@/lib/types";
import { AskScreen } from "./AskScreen";
import { CategoryScreen } from "./CategoryScreen";
import { LoadingScreen, StepsScreen, type Question } from "./StepsScreen";
import { ResultsScreen } from "./ResultsScreen";
import { BUDGETS, type Answers, type BudgetKey, type CatalogRow, type CategoryOption, type PopExample, type RankerName, type ResultRow, type TrySuggestion } from "./types";

type Screen = "ask" | "category" | "steps" | "loading" | "results";
type From = "ask" | "category";

export interface FindInitial {
  view: string | null;
  q: string | null;
  category: string | null;
  /** One priority, from a "Try" suggestion link. */
  priority: string | null;
  /** Comma-separated priorities, from a shared results link. */
  p: string | null;
  budget: string | null;
  sub: string | null;
}

const NONE = "__none__";
// The loading screen stays up at least this long so it reads as a step, not a flicker.
const MIN_LOADING_MS = 700;

function budgetCents(key: BudgetKey | undefined): number | undefined {
  return BUDGETS.find((b) => b.key === key)?.cents ?? undefined;
}

function isBudgetKey(v: string | null): v is BudgetKey {
  return BUDGETS.some((b) => b.key === v);
}

function defaultPriorities(category: CategoryId): PriorityKey[] {
  return getCategoryConfig(category).priorities.slice(0, 3).map((p) => p.key);
}

function prioritiesFrom(category: CategoryId, answers: Answers): PriorityKey[] {
  const picked = [answers.first, answers.second].filter((k): k is PriorityKey => Boolean(k));
  return picked.length > 0 ? [...new Set(picked)] : defaultPriorities(category);
}

function buildQuestions(category: CategoryId, answers: Answers): Question[] {
  const cfg = getCategoryConfig(category);
  const qs: Question[] = [];
  if (cfg.subcategories && cfg.subcategories.length > 0) {
    qs.push({
      id: "sub",
      title: `What kind of ${cfg.label.toLowerCase()}?`,
      hint: "Narrow it down a little, or pick any kind.",
      options: [...cfg.subcategories.map((s) => ({ value: s.key, label: s.label })), { value: NONE, label: "Any kind" }],
      selected: answers.subcategoryKey === undefined ? null : (answers.subcategoryKey ?? NONE),
    });
  }
  qs.push({
    id: "first",
    title: "What matters most?",
    hint: "Pick one. We weigh the reviews that talk about it.",
    options: cfg.priorities.map((p) => ({ value: p.key, label: p.label })),
    selected: answers.first ?? null,
  });
  qs.push({
    id: "second",
    title: "Anything else that matters?",
    hint: "A second priority, if you have one. You can change both later.",
    options: [...cfg.priorities.filter((p) => p.key !== answers.first).map((p) => ({ value: p.key, label: p.label })), { value: NONE, label: "Nothing else" }],
    selected: answers.second === undefined ? null : (answers.second ?? NONE),
  });
  qs.push({
    id: "budget",
    title: "What’s your budget?",
    hint: "Per product, roughly. Anything above it is left out before ranking.",
    options: BUDGETS.map((b) => ({ value: b.key, label: b.label })),
    selected: answers.budget ?? null,
  });
  return qs;
}

function setUrl(params: Record<string, string | null | undefined>) {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) search.set(k, v);
  const qs = search.toString();
  // A shallow URL update: the flow lives in this component, the URL only mirrors it so the nav tab
  // follows and a results link can be shared or reloaded.
  window.history.replaceState(null, "", qs ? `/find?${qs}` : "/find");
}

interface Boot {
  screen: Screen;
  from: From;
  category: CategoryId | null;
  answers: Answers;
  notice: string | null;
  /** True when the link already names a category and priorities: rank straight away. */
  runNow: boolean;
  url: Record<string, string | null>;
}

/** Where a link drops the shopper: read once, on arrival. */
function bootFrom(initial: FindInitial, available: CategoryId[]): Boot {
  const origin: From = initial.view === "category" ? "category" : "ask";
  const cat = initial.category;
  if (cat && isKnownCategory(cat)) {
    if (!available.includes(cat)) {
      return {
        screen: "category",
        from: "category",
        category: null,
        answers: {},
        notice: `No ${getCategoryConfig(cat).label.toLowerCase()} products meet RateIt's bar yet (a U.S. price, a working photo and at least 5 detailed reviews). Here are the categories that do.`,
        runNow: false,
        url: { view: "category" },
      };
    }
    const cfg = getCategoryConfig(cat);
    const keys = (initial.p ?? initial.priority ?? "").split(",").filter((k) => cfg.priorities.some((d) => d.key === k)) as PriorityKey[];
    const sub = initial.sub && cfg.subcategories?.some((s) => s.key === initial.sub) ? initial.sub : null;
    if (keys.length > 0) {
      return {
        screen: "loading",
        from: origin,
        category: cat,
        answers: { first: keys[0], second: keys[1] ?? null, budget: isBudgetKey(initial.budget) ? initial.budget : "any", subcategoryKey: sub },
        notice: null,
        runNow: true,
        url: {},
      };
    }
    return { screen: "steps", from: origin, category: cat, answers: {}, notice: null, runNow: false, url: { view: origin === "category" ? "category" : null, category: cat } };
  }
  if (initial.q && initial.q.trim()) {
    const m = matchQuery(initial.q, available);
    if (m.category) {
      return {
        screen: "steps",
        from: "ask",
        category: m.category,
        answers: { first: m.priorities[0], second: m.priorities[1], subcategoryKey: m.subcategoryKey ?? undefined },
        notice: null,
        runNow: false,
        url: { category: m.category },
      };
    }
    return {
      screen: "category",
      from: "ask",
      category: null,
      answers: {},
      notice: `We could not tell what kind of product “${initial.q.trim()}” is. Pick a category to continue.`,
      runNow: false,
      url: { view: "category" },
    };
  }
  if (initial.view === "category") return { screen: "category", from: "category", category: null, answers: {}, notice: null, runNow: false, url: { view: "category" } };
  return { screen: "ask", from: "ask", category: null, answers: {}, notice: null, runNow: false, url: {} };
}

export function FindFlow({
  initial,
  categories,
  suggestions,
  examples,
}: {
  initial: FindInitial;
  categories: CategoryOption[];
  suggestions: TrySuggestion[];
  examples: PopExample[];
}) {
  const available = useMemo(() => categories.map((c) => c.category), [categories]);
  const [boot] = useState(() => bootFrom(initial, available));
  const [screen, setScreen] = useState<Screen>(boot.screen);
  const [from, setFrom] = useState<From>(boot.from);
  const [query, setQuery] = useState(initial.q ?? "");
  const [notice, setNotice] = useState<string | null>(boot.notice);
  const [category, setCategory] = useState<CategoryId | null>(boot.category);
  const [answers, setAnswers] = useState<Answers>(boot.answers);
  const [step, setStep] = useState(0);
  const [catalog, setCatalog] = useState<CatalogRow[]>([]);
  const [results, setResults] = useState<ResultRow[]>([]);
  const [ranker, setRanker] = useState<RankerName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const catalogKey = useRef<string | null>(null);
  const runId = useRef(0);

  const run = useCallback(
    async (cat: CategoryId, next: Answers, origin: From, opts: { showLoading: boolean; syncUrl?: boolean }) => {
      const id = ++runId.current;
      const priorities = prioritiesFrom(cat, next);
      const sub = next.subcategoryKey ?? null;
      if (opts.showLoading) setScreen("loading");
      setError(null);
      if (opts.syncUrl !== false) setUrl({ view: origin === "category" ? "category" : null, category: cat, p: priorities.join(","), budget: next.budget && next.budget !== "any" ? next.budget : null, sub });
      const key = `${cat}|${sub ?? ""}`;
      try {
        const [catalogRows, ranked] = await Promise.all([
          catalogKey.current === key
            ? Promise.resolve(null)
            : fetch(`/api/products?category=${cat}${sub ? `&subcategory=${encodeURIComponent(sub)}` : ""}`)
                .then((r) => (r.ok ? r.json() : Promise.reject(new Error("products"))))
                .then((d: { products: CatalogRow[] }) => d.products),
          fetch("/api/rank", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ category: cat, priorities, budgetCents: budgetCents(next.budget), subcategoryKey: sub ?? undefined }),
          }).then((r) => (r.ok ? r.json() : Promise.reject(new Error("rank")))) as Promise<{ results: ResultRow[]; ranker: RankerName }>,
          opts.showLoading ? new Promise((resolve) => setTimeout(resolve, MIN_LOADING_MS)) : Promise.resolve(),
        ]);
        if (id !== runId.current) return;
        if (catalogRows) {
          setCatalog(catalogRows);
          catalogKey.current = key;
        }
        setResults(ranked.results);
        setRanker(ranked.ranker);
      } catch {
        if (id !== runId.current) return;
        setError("Something went wrong finding matches. Please try again.");
        setResults([]);
      }
      setScreen("results");
      window.scrollTo({ top: 0 });
    },
    [],
  );

  const startSteps = useCallback((cat: CategoryId, preset: Answers, origin: From) => {
    setCategory(cat);
    setAnswers(preset);
    setStep(0);
    setFrom(origin);
    setScreen("steps");
    setNotice(null);
    setUrl({ view: origin === "category" ? "category" : null, category: cat });
  }, []);

  // Arriving on a link that already holds a full search runs it at once; anything else only
  // mirrors the starting screen into the URL.
  useEffect(() => {
    // Starts one fetch from the link; the state it sets belongs to that fetch. A link that already
    // names the search keeps its URL as it is: rewriting the URL while the navigation that brought
    // us here is still settling made the next link click reload the page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (boot.runNow && boot.category) void run(boot.category, boot.answers, boot.from, { showLoading: true, syncUrl: false });
    else setUrl(boot.url);
    // Runs once per arrival; FindFlow is keyed on the link, so a new link remounts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (screen === "ask") {
    return (
      <AskScreen
        initialQuery={query}
        notice={notice}
        suggestions={suggestions}
        categories={categories}
        examples={examples}
        onSubmit={(text) => {
          setQuery(text);
          const m = matchQuery(text, available);
          if (m.category) {
            startSteps(m.category, { first: m.priorities[0], second: m.priorities[1], subcategoryKey: m.subcategoryKey ?? undefined }, "ask");
          } else {
            setNotice(`We could not tell what kind of product “${text}” is. Pick a category to continue.`);
            setFrom("ask");
            setScreen("category");
            setUrl({ view: "category" });
          }
        }}
        onPickSuggestion={(s) => {
          // A suggestion is already a full question (a category and a priority the reviews cover),
          // so it goes straight to the ranked list: the fastest path to a verdict.
          setQuery(s.label);
          setCategory(s.category);
          setFrom("ask");
          const preset: Answers = { first: s.priority, budget: "any" };
          setAnswers(preset);
          void run(s.category, preset, "ask", { showLoading: true });
        }}
        onBrowseCategories={() => {
          setNotice(null);
          setFrom("category");
          setScreen("category");
          setUrl({ view: "category" });
        }}
      />
    );
  }

  if (screen === "category" || !category) {
    return (
      <CategoryScreen
        categories={categories}
        notice={notice}
        onPick={(c) => {
          setQuery("");
          startSteps(c.category, {}, "category");
        }}
      />
    );
  }

  const cfg = getCategoryConfig(category);
  const questions = buildQuestions(category, answers);
  const priorities = prioritiesFrom(category, answers);
  const priorityLabels = priorities.map((k) => cfg.priorities.find((d) => d.key === k)?.label ?? k);
  const subLabel = answers.subcategoryKey ? cfg.subcategories?.find((s) => s.key === answers.subcategoryKey)?.label : undefined;

  if (screen === "steps") {
    const finish = (next: Answers) => void run(category, next, from, { showLoading: true });
    return (
      <StepsScreen
        contextLabel={from === "category" || !query ? "Shopping for" : "You asked"}
        contextValue={from === "category" || !query ? (subLabel ? `${subLabel} · ${cfg.label}` : cfg.label) : query}
        questions={questions}
        step={step}
        onAnswer={(qid, value) => {
          const v = value === NONE ? null : value;
          const next: Answers = { ...answers };
          if (qid === "sub") next.subcategoryKey = v;
          if (qid === "first") {
            next.first = v as PriorityKey | null;
            if (next.second === next.first) next.second = undefined;
          }
          if (qid === "second") next.second = v as PriorityKey | null;
          if (qid === "budget") next.budget = (v ?? "any") as BudgetKey;
          setAnswers(next);
          if (step + 1 >= questions.length) finish(next);
          else setStep(step + 1);
        }}
        onBack={() => {
          if (step === 0) {
            setScreen(from);
            setUrl({ view: from === "category" ? "category" : null });
          } else setStep(step - 1);
        }}
        onSkip={() => {
          if (step + 1 >= questions.length) finish(answers);
          else setStep(step + 1);
        }}
      />
    );
  }

  if (screen === "loading") return <LoadingScreen />;

  const budget = answers.budget ?? "any";
  const askedPills = [
    query || cfg.label,
    ...(subLabel ? [subLabel] : []),
    ...priorityLabels,
    ...(budget !== "any" ? [BUDGETS.find((b) => b.key === budget)!.label] : []),
  ];
  const attributeLabels = Object.fromEntries([...cfg.priorities].reverse().map((d) => [d.attribute, d.label]));
  for (const k of priorities) {
    const d = cfg.priorities.find((x) => x.key === k);
    if (d) attributeLabels[d.attribute] = d.label;
  }

  return (
    <ResultsScreen
      category={category}
      listTitle={`${subLabel ?? cfg.label} ranked for you`}
      askedPills={askedPills}
      priorityLabels={priorityLabels}
      attributeLabels={attributeLabels}
      priorityQuery={priorities.join(",")}
      results={results}
      catalog={catalog}
      ranker={ranker}
      budget={budget}
      error={error}
      onEdit={() => {
        setStep(0);
        setScreen("steps");
      }}
      onBudget={(b) => {
        const next = { ...answers, budget: b };
        setAnswers(next);
        void run(category, next, from, { showLoading: false });
      }}
    />
  );
}
