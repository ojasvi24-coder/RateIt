import Link from "next/link";
import { prisma } from "@/lib/db";
import { manualImportAdapter } from "@/lib/ingestion/adapters/manual-import";
import { redditAdapter } from "@/lib/ingestion/adapters/reddit";
import { STUB_ADAPTERS } from "@/lib/ingestion/adapters/stubs";
import { formatRelativeDate } from "@/lib/format";
import { DATASET_SOURCES } from "@/lib/datasets/sources";
import { getKaggleAmazonStatus, KAGGLE_AMAZON_SOURCE_ID } from "@/lib/datasets/kaggleAmazon";
import { getSourceCoverage } from "@/lib/datasets/publish";

// This dashboard shows live, mutable data (ingestion runs, counts); it must never be
// statically prerendered at build time, which would freeze it at whatever the database
// looked like during `next build`.
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const [recentRuns, unresolvedIssues, productCount, draftCount, reviewCount, reviewsByProvider] =
    await Promise.all([
      prisma.ingestionRun.findMany({ orderBy: { startedAt: "desc" }, take: 10 }),
      prisma.ingestionIssue.findMany({
        where: { resolved: false },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { run: true },
      }),
      prisma.product.count({ where: { status: "published" } }),
      prisma.product.count({ where: { status: "draft" } }),
      prisma.review.count(),
      prisma.review.groupBy({ by: ["sourceProvider"], _count: { _all: true } }),
    ]);

  const adapters = [manualImportAdapter, redditAdapter, ...STUB_ADAPTERS];
  const kaggleAmazonStatus = await getKaggleAmazonStatus();
  // These local CSV-based retail importers (scripts/import-*.ts) are not part of the
  // streaming-dataset registry in lib/datasets/sources.ts (that file only covers Hugging
  // Face streamable sources), so their provider ids are listed here directly.
  const retailImportSourceIds = [
    "amazon_sales_kaggle",
    "grikomsn_cellphones",
    "walmart_promptcloud",
    "datafiniti_electronics",
  ];
  const datasetSourceIds = [...Object.keys(DATASET_SOURCES), KAGGLE_AMAZON_SOURCE_ID, ...retailImportSourceIds];
  const coverage = await Promise.all(datasetSourceIds.map((id) => getSourceCoverage(id)));

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 flex flex-col gap-10">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-3xl font-serif-heading">Admin: ingestion status</h1>
        <Link
          href="/admin/import"
          className="rounded-full bg-[var(--color-ink)] text-[var(--color-bg)] px-5 py-2 text-sm font-medium"
        >
          Import reviews
        </Link>
      </div>

      <section className="grid grid-cols-3 gap-4 text-center">
        <div className="rounded-lg border border-[var(--color-border)] p-4">
          <p className="text-2xl font-serif-heading">{productCount}</p>
          <p className="text-xs text-[var(--color-text-muted)]">Published products</p>
        </div>
        <div className="rounded-lg border border-[var(--color-border)] p-4">
          <p className="text-2xl font-serif-heading">{draftCount}</p>
          <p className="text-xs text-[var(--color-text-muted)]">Draft products (pending review)</p>
        </div>
        <div className="rounded-lg border border-[var(--color-border)] p-4">
          <p className="text-2xl font-serif-heading">{reviewCount}</p>
          <p className="text-xs text-[var(--color-text-muted)]">Total reviews stored</p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-serif-heading">Review provenance</h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          Where every stored review actually came from, by provider. A provider only
          appears here once its <code>SourceRule</code> allows storage; see Dataset
          publication coverage below for staged versus published counts per source.
        </p>
        <ul className="flex flex-col gap-2">
          {reviewsByProvider.map((row) => (
            <li
              key={row.sourceProvider}
              className="rounded-lg border border-[var(--color-border)] p-3 flex items-center justify-between text-sm"
            >
              <span className="font-medium">{row.sourceProvider}</span>
              <span className="text-[var(--color-text-muted)]">{row._count._all} review(s)</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-serif-heading">Dataset publication coverage</h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          Staged vs. published per dataset source, queried from the database, not estimated. A
          source only moves rows from staged to published when it is both storage- and
          display-allowed (see <code>lib/datasets/publish.ts</code>).
        </p>
        <ul className="flex flex-col gap-2">
          {coverage.map((c) => (
            <li key={c.source} className="rounded-lg border border-[var(--color-border)] p-4 text-sm">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-medium">{c.source}</span>
                <span
                  className={`text-xs rounded-full px-3 py-1 font-medium shrink-0 ${
                    c.storageAllowed && c.displayAllowed
                      ? "bg-[var(--color-good-bg)] text-[var(--color-good)]"
                      : "bg-[var(--color-gold-bg)] text-[var(--color-gold)]"
                  }`}
                >
                  {c.storageAllowed && c.displayAllowed ? "Publishable" : "Blocked"}
                </span>
              </div>
              <p className="text-[var(--color-text-muted)] mt-1">
                {c.staged} staged &middot; {c.published} published &middot; {c.needsReview} needs review
                (unmatched, low-confidence, or blocked)
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-serif-heading">Source adapters</h2>
        <ul className="flex flex-col gap-2">
          {adapters.map((adapter) => (
            <li
              key={adapter.info.id}
              className="rounded-lg border border-[var(--color-border)] p-4 flex items-start justify-between gap-4"
            >
              <div>
                <p className="font-medium text-[var(--color-text)]">{adapter.info.label}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{adapter.info.requirements}</p>
              </div>
              <span
                className={`text-xs rounded-full px-3 py-1 font-medium shrink-0 ${
                  adapter.isConfigured()
                    ? "bg-[var(--color-good-bg)] text-[var(--color-good)]"
                    : "bg-[var(--color-gold-bg)] text-[var(--color-gold)]"
                }`}
              >
                {adapter.isConfigured() ? "Connected" : "Not connected"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-serif-heading">Streaming dataset sources</h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          Run imports with <code>npm run dataset -- inspect --source &lt;id&gt;</code> (see README).
          These are separate from the review adapters above: a dataset row never counts as a
          product review unless its source rule explicitly allows it.
        </p>
        <ul className="flex flex-col gap-2">
          {Object.values(DATASET_SOURCES).map((source) => (
            <li
              key={source.id}
              className="rounded-lg border border-[var(--color-border)] p-4 flex items-start justify-between gap-4"
            >
              <div>
                <p className="font-medium text-[var(--color-text)]">{source.label}</p>
                <p className="text-xs text-[var(--color-text-muted)] mt-1">{source.statusNote}</p>
              </div>
              <span
                className={`text-xs rounded-full px-3 py-1 font-medium shrink-0 ${
                  source.streamable
                    ? "bg-[var(--color-good-bg)] text-[var(--color-good)]"
                    : "bg-[var(--color-gold-bg)] text-[var(--color-gold)]"
                }`}
              >
                {source.streamable ? "Streamable" : "Disabled"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-serif-heading">Cloud dataset workers</h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          Runs outside this app entirely (see <code>workers/kaggle-amazon-import/</code>); this app only
          receives and stages already-downloaded batches at <code>/api/admin/import/amazon-kaggle</code>.
        </p>
        <ul className="flex flex-col gap-2">
          <li className="rounded-lg border border-[var(--color-border)] p-4 flex items-start justify-between gap-4">
            <div>
              <p className="font-medium text-[var(--color-text)]">{kaggleAmazonStatus.info.label}</p>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">{kaggleAmazonStatus.info.statusNote}</p>
              <p className="text-xs text-[var(--color-text-muted)] mt-2">
                {kaggleAmazonStatus.recordCount} row(s) staged &middot; {kaggleAmazonStatus.matchedCount} matched to
                a product (research-staging only; never shown on a product page)
              </p>
            </div>
            <span className="text-xs rounded-full px-3 py-1 font-medium shrink-0 bg-[var(--color-gold-bg)] text-[var(--color-gold)]">
              {kaggleAmazonStatus.rule?.storageAllowed ? "Storage allowed" : "Dry-run only"}
            </span>
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-serif-heading">Recent ingestion runs</h2>
        {recentRuns.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">No imports yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {recentRuns.map((run) => (
              <li key={run.id} className="rounded-lg border border-[var(--color-border)] p-4 text-sm">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-medium">{run.adapter}</span>
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {formatRelativeDate(run.startedAt.toISOString())}
                  </span>
                </div>
                <p className="text-[var(--color-text-muted)] mt-1">
                  status: {run.status} &middot; found {run.itemsFound} &middot; imported {run.itemsImported}{" "}
                  &middot; duplicate {run.itemsDuplicate} &middot; unmatched/invalid {run.itemsUnmatched}
                </p>
                {run.sourceRef && (
                  <p className="text-[var(--color-text-muted)] mt-1 break-all">source: {run.sourceRef}</p>
                )}
                {run.errorMessage && (
                  <p className="text-[var(--color-primary-dark)] mt-1">{run.errorMessage}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-serif-heading">Needs review ({unresolvedIssues.length})</h2>
        {unresolvedIssues.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">Nothing waiting on review.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {unresolvedIssues.map((issue) => (
              <li key={issue.id} className="rounded-lg border border-[var(--color-gold)] bg-[var(--color-gold-bg)] p-4 text-sm">
                <p className="font-medium">{issue.type}</p>
                <p className="mt-1">{issue.message}</p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-[var(--color-text-muted)]">Raw payload</summary>
                  <pre className="mt-1 text-xs whitespace-pre-wrap break-words">{issue.rawPayload}</pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
