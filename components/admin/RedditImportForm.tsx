"use client";

import { useState } from "react";

interface ImportSummary {
  runId: string;
  status: string;
  itemsFound: number;
  itemsImported: number;
  itemsDuplicate: number;
  itemsUnmatched: number;
  errorMessage?: string;
}

export default function RedditImportForm({
  configured,
  missingVars,
}: {
  configured: boolean;
  missingVars: string[];
}) {
  const [postUrl, setPostUrl] = useState("");
  const [productId, setProductId] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const submit = async () => {
    setStatus("loading");
    setErrorText(null);
    try {
      const res = await fetch("/api/admin/import/reddit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postUrl, productId }),
      });
      const data = (await res.json().catch(() => null)) as (ImportSummary & { error?: string }) | null;
      if (!res.ok) {
        setErrorText(data?.error ?? "Import failed.");
        setStatus("error");
        return;
      }
      setSummary(data as ImportSummary);
      setStatus("done");
    } catch {
      setErrorText("Could not reach the import endpoint.");
      setStatus("error");
    }
  };

  return (
    <div className="card flex flex-col gap-6 p-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-serif-heading">Import from Reddit</h2>
          <p className="mt-2 text-sm text-[var(--color-text)]">
            Real collector against Reddit&apos;s official Data API (OAuth2), not page
            scraping. Comments import as forum-source reviews on the product you specify.
            This is a manual match: Reddit has no product identifiers, so there is no
            identifier-based confidence check here. The product slug below is taken as
            given, not verified against the post content.
          </p>
        </div>
        <span
          className={`chip shrink-0 ${configured ? "bg-[var(--color-good-bg)] text-[var(--color-good)]" : "bg-[var(--color-gold-bg)] text-[var(--color-gold)]"}`}
        >
          {configured ? "Connected" : "Not connected"}
        </span>
      </div>

      {!configured && (
        <p className="text-sm text-[var(--color-text-muted)] rounded-lg border border-[var(--color-gold)] bg-[var(--color-gold-bg)] p-4">
          Reddit collector is not configured: set {missingVars.join(", ")} in{" "}
          <code>.env.local</code>. See README for how to register a Reddit app and get
          these values. Imports will fail honestly until then; nothing here substitutes
          fake data.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="reddit-url" className="text-sm font-medium text-[var(--color-text)]">
            Reddit post URL
          </label>
          <input
            id="reddit-url"
            type="url"
            value={postUrl}
            onChange={(e) => setPostUrl(e.target.value)}
            placeholder="https://www.reddit.com/r/headphones/comments/abc123/..."
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="reddit-product" className="text-sm font-medium text-[var(--color-text)]">
            RateIt product slug
          </label>
          <input
            id="reddit-product"
            type="text"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            placeholder="nimbus-anc"
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={status === "loading" || !postUrl.trim() || !productId.trim()}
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
