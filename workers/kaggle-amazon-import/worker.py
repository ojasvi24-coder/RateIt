#!/usr/bin/env python3
"""
Cloud-only worker for RateIt's Amazon US Customer Reviews (Kaggle) import.

This is the ONE place in the RateIt project that is allowed to actually call
`kagglehub.dataset_download(...)`. It is meant to run in a cloud job (GitHub Actions,
Cloud Run Jobs, Fly.io Machines, etc.), never on a contributor's own machine, per the
brief this was built against: "Do not download or cache dataset files on my computer."

Flow: Kaggle dataset (via kagglehub) -> incremental parsing (streaming, bounded memory,
never a full DataFrame) -> normalized batches POSTed to RateIt's own
/api/admin/import/amazon-kaggle, which does the actual database write. This script never
touches RateIt's database directly.

Checkpointing is server-side, not local-disk: before importing, this worker asks RateIt
"what's the next row index you haven't seen for this file", via GET on the same admin
route. That is correct for an ephemeral cloud job whose local disk will not exist on the
next run. Honest limitation: resuming this way skips re-importing rows RateIt already has
(checked both here and, as a second safety net, server-side via externalId dedup), but it
does NOT skip re-downloading the Kaggle file itself unless KAGGLEHUB_CACHE points at a
volume that actually persists between runs on your chosen platform -- document that
clearly if you rely on it.

Schema caveat: this project could not verify the real column names of the named Kaggle
dataset (its listing page did not surface in search; see ../../DECISIONS.md). The
DEFAULT_COLUMN_MAP below is a best-effort guess at a commonly seen Amazon-reviews export
shape, NOT a confirmed fact. Run `inspect` first and pass --column-map for a real import.

Nothing in this file is executed by the RateIt coding session that wrote it -- see
../../DECISIONS.md for why, and README.md in this directory for how a human runs it for
real, on their own cloud account.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import json
import os
import shutil
import signal
import sys
import tempfile
from dataclasses import dataclass
from typing import Any, Iterator

# Guess at a common Amazon-review CSV export shape (e.g. the well-known Datafiniti
# "Consumer Reviews of Amazon Products" column set, which several "amazon reviews" Kaggle
# uploads repackage). UNVERIFIED for this specific dataset -- confirm with `inspect` and
# override with --column-map before a real import.
DEFAULT_COLUMN_MAP = {
    "externalReviewId": "reviews.id",
    "asin": "asins",
    "productTitle": "name",
    "category": "categories",
    "rating": "reviews.rating",
    "text": "reviews.text",
    "date": "reviews.date",
    "helpfulVotes": "reviews.numHelpful",
    "imageUrls": "imageURLs",
}

DEFAULT_MAX_DOWNLOAD_BYTES = 2 * 1024 ** 3  # 2 GiB; override with --max-download-bytes
DEFAULT_RATING_SCALE = 5


class WorkerError(Exception):
    pass


_stop_requested = False


def _handle_sigint(signum: int, frame: Any) -> None:  # noqa: ARG001
    global _stop_requested
    print("\nSIGINT received: will stop after the current batch finishes posting.", file=sys.stderr)
    _stop_requested = True


def admin_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


def check_file_size(handle: str, filename: str, max_bytes: int) -> int:
    """Looks up the selected file's size via the official `kaggle` API client (metadata
    only, no download) and refuses if it exceeds max_bytes or available disk. Returns the
    confirmed size in bytes."""
    from kaggle.api.kaggle_api_extended import KaggleApi  # imported lazily: optional until used

    api = KaggleApi()
    api.authenticate()
    files = api.dataset_list_files(handle).files
    match = next((f for f in files if str(f.name) == filename), None)
    if match is None:
        names = ", ".join(str(f.name) for f in files)
        raise WorkerError(f'File "{filename}" not found in {handle}. Available files: {names}')

    size_bytes = int(match.total_bytes)
    if size_bytes > max_bytes:
        raise WorkerError(
            f"{filename} is {size_bytes:,} bytes, over the configured ceiling of {max_bytes:,}. "
            "Pass --max-download-bytes to raise it deliberately, or pick a smaller file. "
            "A small --limit on rows imported does NOT bound this download size: "
            "kagglehub fetches the whole file, not a row range."
        )

    free_bytes = shutil.disk_usage(tempfile.gettempdir()).free
    if size_bytes > free_bytes * 0.9:
        raise WorkerError(
            f"{filename} is {size_bytes:,} bytes; only {free_bytes:,} free on this worker's disk. Aborting."
        )
    return size_bytes


def download_file(handle: str, filename: str, cache_dir: str) -> str:
    """Downloads exactly one file from the dataset into `cache_dir` via kagglehub, and
    returns its local path. Never downloads the whole dataset."""
    os.environ["KAGGLEHUB_CACHE"] = cache_dir
    import kagglehub  # imported after KAGGLEHUB_CACHE is set, since it reads that env var at import/use time

    result_path = kagglehub.dataset_download(handle, path=filename)
    if os.path.isfile(result_path):
        return result_path
    candidate = os.path.join(result_path, filename)
    if os.path.isfile(candidate):
        return candidate
    raise WorkerError(f"kagglehub returned {result_path!r}, but could not find {filename!r} under it.")


def open_rows(path: str) -> Iterator[dict[str, str]]:
    """Streams CSV rows one at a time (csv.DictReader over a lazy file handle) -- never
    reads the whole file into memory, and never into a DataFrame."""
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", newline="", encoding="utf-8", errors="replace") as f:
        reader = csv.DictReader(f)
        yield from reader


def normalize_row(raw: dict[str, str], row_index: int, column_map: dict[str, str]) -> dict[str, Any] | None:
    text = raw.get(column_map.get("text", ""), "").strip()
    if not text:
        return None

    row: dict[str, Any] = {"rowIndex": row_index, "text": text, "ratingScale": DEFAULT_RATING_SCALE}

    for field in ("externalReviewId", "asin", "productTitle", "category", "date"):
        col = column_map.get(field)
        if col and raw.get(col):
            row[field] = raw[col]

    rating_col = column_map.get("rating")
    if rating_col and raw.get(rating_col):
        try:
            row["rating"] = float(raw[rating_col])
        except ValueError:
            pass

    helpful_col = column_map.get("helpfulVotes")
    if helpful_col and raw.get(helpful_col):
        try:
            row["helpfulVotes"] = int(float(raw[helpful_col]))
        except ValueError:
            pass

    images_col = column_map.get("imageUrls")
    if images_col and raw.get(images_col):
        row["imageUrls"] = [u.strip() for u in raw[images_col].split(",") if u.strip()]

    return row


def get_resume_offset(base_url: str, token: str, filename: str) -> int:
    import requests

    resp = requests.get(
        f"{base_url}/api/admin/import/amazon-kaggle",
        params={"file": filename},
        headers=admin_headers(token),
        timeout=30,
    )
    resp.raise_for_status()
    data = resp.json()
    return int(data.get("resumeOffset") or 0)


def post_batch(
    base_url: str, token: str, filename: str, rows: list[dict[str, Any]], dry_run: bool, confirm_large: bool
) -> dict[str, Any]:
    import requests

    resp = requests.post(
        f"{base_url}/api/admin/import/amazon-kaggle",
        headers=admin_headers(token),
        json={"file": filename, "rows": rows, "dryRun": dry_run, "confirmLargeImport": confirm_large},
        timeout=60,
    )
    if resp.status_code >= 400:
        raise WorkerError(f"RateIt rejected the batch ({resp.status_code}): {resp.text[:500]}")
    return resp.json()


@dataclass
class Totals:
    processed: int = 0
    imported: int = 0
    duplicate: int = 0
    skipped: int = 0
    failed: int = 0
    matched: int = 0

    def add(self, summary: dict[str, Any]) -> None:
        for key in ("processed", "imported", "duplicate", "skipped", "failed", "matched"):
            setattr(self, key, getattr(self, key) + int(summary.get(key, 0)))


def run_import(args: argparse.Namespace) -> None:
    signal.signal(signal.SIGINT, _handle_sigint)

    column_map = DEFAULT_COLUMN_MAP
    if args.column_map:
        with open(args.column_map, "r", encoding="utf-8") as f:
            column_map = json.load(f)
        print("Using custom --column-map.", file=sys.stderr)
    else:
        print(
            "WARNING: using the built-in DEFAULT_COLUMN_MAP, an unverified guess at this "
            "dataset's real columns. Run `inspect` first and pass --column-map for a real import.",
            file=sys.stderr,
        )

    token = os.environ.get("RATEIT_ADMIN_ACCESS_TOKEN")
    if not token:
        raise WorkerError("RATEIT_ADMIN_ACCESS_TOKEN is not set.")
    base_url = args.rateit_url or os.environ.get("RATEIT_URL")
    if not base_url:
        raise WorkerError("--rateit-url or RATEIT_URL is required.")

    start_offset = 0
    if args.resume:
        start_offset = get_resume_offset(base_url, token, args.file)
        print(f"Resuming from server-reported offset {start_offset} for {args.file}.", file=sys.stderr)

    check_file_size(args.handle, args.file, args.max_download_bytes)

    cache_dir = tempfile.mkdtemp(prefix="rateit-kagglehub-")
    totals = Totals()
    try:
        local_path = download_file(args.handle, args.file, cache_dir)
        print(f"Downloaded to {local_path} (cache dir {cache_dir}, will be deleted on exit).", file=sys.stderr)

        batch: list[dict[str, Any]] = []
        rows_seen = 0
        for row_index, raw in enumerate(open_rows(local_path)):
            if row_index < start_offset:
                continue
            if rows_seen >= args.limit:
                break
            normalized = normalize_row(raw, row_index, column_map)
            rows_seen += 1
            if normalized is None:
                totals.processed += 1
                totals.skipped += 1
                continue
            batch.append(normalized)

            if len(batch) >= args.batch_size:
                summary = post_batch(base_url, token, args.file, batch, args.dry_run, args.confirm_large_import)
                totals.add(summary)
                print(f"  batch posted: {summary}", file=sys.stderr)
                batch = []
                if _stop_requested:
                    print("Stopping after this batch as requested. Re-run with --resume to continue.", file=sys.stderr)
                    break

        if batch and not _stop_requested:
            summary = post_batch(base_url, token, args.file, batch, args.dry_run, args.confirm_large_import)
            totals.add(summary)
            print(f"  final batch posted: {summary}", file=sys.stderr)
    finally:
        shutil.rmtree(cache_dir, ignore_errors=True)
        print(f"Cleaned up {cache_dir}.", file=sys.stderr)

    print(json.dumps(totals.__dict__, indent=2))


def run_inspect(args: argparse.Namespace) -> None:
    """Downloads the selected file (a real download, same as a real import would do) and
    prints its actual column names + first row, then deletes it. Use this before a real
    import to confirm/build an accurate --column-map, since this project could not verify
    this dataset's schema ahead of time."""
    check_file_size(args.handle, args.file, args.max_download_bytes)
    cache_dir = tempfile.mkdtemp(prefix="rateit-kagglehub-inspect-")
    try:
        local_path = download_file(args.handle, args.file, cache_dir)
        for row in open_rows(local_path):
            print("Columns:", list(row.keys()))
            print("First row:", json.dumps(row, indent=2))
            break
        else:
            print("File has no data rows.")
    finally:
        shutil.rmtree(cache_dir, ignore_errors=True)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--handle", default="cynthiarempel/amazon-us-customer-reviews-dataset")
    common.add_argument("--file", required=True, help="Exact file name within the Kaggle dataset.")
    common.add_argument("--max-download-bytes", type=int, default=DEFAULT_MAX_DOWNLOAD_BYTES)

    inspect_parser = sub.add_parser("inspect", parents=[common], help="Download one file and print its schema.")
    inspect_parser.set_defaults(func=run_inspect)

    import_parser = sub.add_parser("import", parents=[common], help="Download, parse, and POST to RateIt.")
    import_parser.add_argument("--limit", type=int, default=1000)
    import_parser.add_argument("--batch-size", type=int, default=100)
    import_parser.add_argument("--dry-run", action="store_true")
    import_parser.add_argument("--resume", action="store_true")
    import_parser.add_argument("--confirm-large-import", action="store_true")
    import_parser.add_argument("--column-map", help="Path to a JSON file mapping normalized fields to real column names.")
    import_parser.add_argument("--rateit-url")
    import_parser.set_defaults(func=run_import)

    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()
    try:
        args.func(args)
    except WorkerError as e:
        print(f"error: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
