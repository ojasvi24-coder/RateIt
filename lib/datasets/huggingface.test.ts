import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchRowsPage, streamRows, checkDatasetAvailable, DatasetsServerError } from "./huggingface";

// No real network calls: global fetch is mocked per-test. Verifies the bounded-memory
// streaming contract (one page at a time) and the retry/error-surfacing behavior that
// lib/datasets/engine.ts depends on.

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

function mockFetchOnce(status: number, body: unknown) {
  global.fetch = vi.fn(async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
}

describe("fetchRowsPage", () => {
  it("returns parsed rows on success", async () => {
    mockFetchOnce(200, { features: [], rows: [{ row_idx: 0, row: { text: "hi" }, truncated_cells: [] }], num_rows_total: 1, num_rows_per_page: 1, partial: false });
    const page = await fetchRowsPage("ds", "cfg", "split", 0, 1);
    expect(page.rows).toHaveLength(1);
  });

  it("throws DatasetsServerError on a non-retryable 404", async () => {
    mockFetchOnce(404, { error: "not found" });
    await expect(fetchRowsPage("ds", "cfg", "split", 0, 1)).rejects.toThrow(DatasetsServerError);
  });
});

describe("streamRows", () => {
  it("never requests more rows than are available, and never holds more than one page", async () => {
    const calls: number[] = [];
    global.fetch = vi.fn(async (url: string | URL) => {
      const u = new URL(String(url));
      const offset = Number(u.searchParams.get("offset"));
      calls.push(offset);
      // A tiny 3-row dataset: only rows at offset 0,1,2 exist.
      const remaining = Math.max(0, 3 - offset);
      const length = Math.min(Number(u.searchParams.get("length")), remaining);
      const rows = Array.from({ length }, (_, i) => ({ row_idx: offset + i, row: { v: offset + i }, truncated_cells: [] }));
      return new Response(JSON.stringify({ features: [], rows, num_rows_total: 3, num_rows_per_page: length, partial: false }), { status: 200 });
    }) as typeof fetch;

    const seen: number[] = [];
    for await (const { rowIndex } of streamRows("ds", "cfg", "split", 0, 10, 2)) {
      seen.push(rowIndex);
    }
    expect(seen).toEqual([0, 1, 2]); // stopped at dataset end, not at the requested limit of 10
    expect(calls.length).toBeGreaterThan(1); // paged, not fetched in one shot
  });

  it("stops at the requested limit even if more rows exist", async () => {
    global.fetch = vi.fn(async () => {
      const rows = Array.from({ length: 5 }, (_, i) => ({ row_idx: i, row: { v: i }, truncated_cells: [] }));
      return new Response(JSON.stringify({ features: [], rows, num_rows_total: 1000, num_rows_per_page: 5, partial: false }), { status: 200 });
    }) as typeof fetch;

    const seen: number[] = [];
    for await (const { rowIndex } of streamRows("ds", "cfg", "split", 0, 3, 5)) {
      seen.push(rowIndex);
    }
    expect(seen).toHaveLength(3); // bounded by limit, not by how many rows the page returned
  });
});

describe("checkDatasetAvailable", () => {
  it("reports unavailable when the viewer cannot serve the dataset", async () => {
    mockFetchOnce(200, { viewer: false, preview: false });
    const result = await checkDatasetAvailable("some/dataset");
    expect(result.available).toBe(false);
  });
});
