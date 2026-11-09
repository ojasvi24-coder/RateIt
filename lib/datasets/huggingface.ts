/**
 * Thin client for Hugging Face's public datasets-server REST API
 * (https://datasets-server.huggingface.co), used instead of Python's `datasets` library
 * so this project's streaming dataset importer stays in Node/TypeScript per CLAUDE.md's
 * "keep dependencies lean" rule. The /rows endpoint returns a bounded JSON slice at a
 * given offset without downloading or materializing the full dataset, which is what makes
 * this a genuine streaming/bounded-memory path rather than "download then slice".
 *
 * Only datasets with a Parquet export are served by this API (HF auto-converts most
 * datasets, but one that requires a custom loading script, like McAuley-Lab's Amazon
 * Reviews 2023, is not auto-converted and returns a clear error here). Verified against
 * the live API as of this writing (Nov 2026): stanfordnlp/imdb works, McAuley-Lab's Amazon
 * Reviews 2023 does not (confirmed 404 on /rows and an explicit
 * "runs arbitrary Python code" error on /splits). See DECISIONS.md.
 */

const BASE_URL = "https://datasets-server.huggingface.co";
const FETCH_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;

export class DatasetsServerError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "DatasetsServerError";
  }
}

export interface DatasetRowsResponse {
  features: { feature_idx: number; name: string; type: unknown }[];
  rows: { row_idx: number; row: Record<string, unknown>; truncated_cells: string[] }[];
  num_rows_total: number;
  num_rows_per_page: number;
  partial: boolean;
}

async function getWithRetry(url: string, attempt = 1): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (error) {
    if (attempt >= MAX_RETRIES) {
      throw new DatasetsServerError(
        `Network error after ${MAX_RETRIES} attempts: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    await new Promise((r) => setTimeout(r, 500 * attempt));
    return getWithRetry(url, attempt + 1);
  }

  if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
    await new Promise((r) => setTimeout(r, 500 * attempt));
    return getWithRetry(url, attempt + 1);
  }

  return res;
}

/** Checks whether HF's dataset viewer can actually serve this dataset/config/split before
 * any import attempt — avoids a confusing row-level failure for a structurally unsupported
 * dataset (no Parquet export, gated, or nonexistent). */
export async function checkDatasetAvailable(
  datasetId: string,
): Promise<{ available: boolean; reason?: string }> {
  const url = `${BASE_URL}/is-valid?dataset=${encodeURIComponent(datasetId)}`;
  const res = await getWithRetry(url);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    return { available: false, reason: `HF is-valid check failed (${res.status}): ${body.slice(0, 300)}` };
  }
  const data = (await res.json()) as { viewer?: boolean; preview?: boolean };
  if (!data.viewer && !data.preview) {
    return {
      available: false,
      reason:
        "Dataset viewer is not available for this dataset (likely requires a custom loading " +
        "script and has no Parquet export, or is gated/private).",
    };
  }
  return { available: true };
}

/** Fetches one bounded page of rows. Never fetches more than `length` rows regardless of
 * dataset size, so memory use per call is bounded by the caller's page size, not the
 * dataset's total row count. */
export async function fetchRowsPage(
  datasetId: string,
  config: string,
  split: string,
  offset: number,
  length: number,
): Promise<DatasetRowsResponse> {
  const url =
    `${BASE_URL}/rows?dataset=${encodeURIComponent(datasetId)}&config=${encodeURIComponent(config)}` +
    `&split=${encodeURIComponent(split)}&offset=${offset}&length=${length}`;
  const res = await getWithRetry(url);
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new DatasetsServerError(`GET /rows failed (${res.status}): ${body.slice(0, 500)}`, res.status);
  }
  return (await res.json()) as DatasetRowsResponse;
}

/**
 * Async generator that streams rows page-by-page starting at `startOffset`, stopping at
 * `limit` total rows or the dataset's end, whichever comes first. Bounded memory: only one
 * page (at most `pageSize` rows) is ever held at a time, never the whole dataset.
 */
export async function* streamRows(
  datasetId: string,
  config: string,
  split: string,
  startOffset: number,
  limit: number,
  pageSize = 100,
): AsyncGenerator<{ rowIndex: number; row: Record<string, unknown> }, void, unknown> {
  let offset = startOffset;
  let yielded = 0;
  while (yielded < limit) {
    const length = Math.min(pageSize, limit - yielded);
    const page = await fetchRowsPage(datasetId, config, split, offset, length);
    if (page.rows.length === 0) return; // reached the end of the split
    // Defensive truncation: never yield more than `length` rows even if the server
    // returned extra (a lenient or misbehaving server should not be able to push this
    // generator past the caller's requested limit).
    const rows = page.rows.slice(0, length);
    for (const r of rows) {
      yield { rowIndex: r.row_idx, row: r.row };
      yielded++;
    }
    offset += rows.length;
    if (page.rows.length < length) return; // short page: end of split
  }
}
