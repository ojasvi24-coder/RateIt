"use client";

import { useState } from "react";

const EXAMPLE = JSON.stringify(
  [
    {
      product: { slug: "nimbus-anc" },
      text: "Imported example review: battery lasted my whole trip and the case did not scratch after a month of daily use.",
      rating: 5,
      ratingScale: 5,
      sourceType: "marketplace",
      sourceName: "Example Import",
      sourceUrl: "https://example.com/reviews/nimbus-anc/imported-1",
      disclosure: "none_stated",
      reviewerContextTags: ["frequent_flyer"],
      attributeMentions: [
        { attribute: "battery", polarity: "positive", note: "lasted the whole trip" },
      ],
    },
  ],
  null,
  2,
);

interface ImportSummary {
  runId: string;
  status: string;
  itemsFound: number;
  itemsImported: number;
  itemsDuplicate: number;
  itemsUnmatched: number;
  errorMessage?: string;
}

export default function ManualImportForm() {
  const [payload, setPayload] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const submit = async () => {
    setStatus("loading");
    setErrorText(null);
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(payload);
    } catch {
      setErrorText("That is not valid JSON.");
      setStatus("error");
      return;
    }
    try {
      const res = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsedBody),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorText(body?.error ?? "Import failed.");
        setStatus("error");
        return;
      }
      const data = (await res.json()) as ImportSummary;
      setSummary(data);
      setStatus("done");
    } catch {
      setErrorText("Could not reach the import endpoint.");
      setStatus("error");
    }
  };

  return (
    <div className="card flex flex-col gap-6 p-6">
      <div>
        <h2 className="text-2xl font-serif-heading">Manual import</h2>
        <p className="mt-2 text-sm text-[var(--color-text)]">
          Paste a JSON array of reviews. Each row matches a product by{" "}
          <code>product.slug</code>, <code>product.identifier</code>, or creates a new
          draft product via <code>product.create</code>. Duplicate content (same product,
          same text) is skipped automatically.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <label htmlFor="import-payload" className="text-sm font-medium text-[var(--color-text)]">
            JSON payload
          </label>
          <button
            type="button"
            onClick={() => setPayload(EXAMPLE)}
            className="text-xs text-[var(--color-blue)] underline"
          >
            Load example
          </button>
        </div>
        <textarea
          id="import-payload"
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
          rows={14}
          className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-xs font-mono"
          placeholder="[ { &quot;product&quot;: { &quot;slug&quot;: &quot;nimbus-anc&quot; }, &quot;text&quot;: &quot;...&quot;, &quot;sourceName&quot;: &quot;...&quot; } ]"
        />
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={status === "loading" || !payload.trim()}
        className="self-start rounded-full bg-[var(--color-ink)] text-[var(--color-bg)] px-6 py-3 text-sm font-medium disabled:opacity-60"
      >
        {status === "loading" ? "Importing..." : "Run import"}
      </button>

      {status === "error" && errorText && (
        <p className="text-sm text-[var(--color-primary-dark)]">{errorText}</p>
      )}

      {status === "done" && summary && (
        <div className="rounded-lg border border-[var(--color-good)] bg-[var(--color-good-bg)] p-4 text-sm text-[var(--color-text)]">
          <p className="font-medium">Run status: {summary.status}</p>
          <p className="mt-1">
            Found {summary.itemsFound}, imported {summary.itemsImported}, duplicate{" "}
            {summary.itemsDuplicate}, unmatched or invalid {summary.itemsUnmatched}.
          </p>
          {summary.errorMessage && <p className="mt-1">{summary.errorMessage}</p>}
        </div>
      )}
    </div>
  );
}
