#!/usr/bin/env python3
"""
One-time, local-only inspection of the Kaggle "Amazon Sales Dataset"
(karkavelrajaj/amazon-sales-dataset, CC BY-NC-SA 4.0), run by an operator on their own
machine for local, non-commercial development. See README.md in this directory. Never
guesses the dataset's real shape: this script exists specifically so the Node importer's
category mapping and review-splitting logic are built from real output, not assumptions.
"""

import os
import sys
from pathlib import Path

CACHE_DIR = Path(__file__).parent / ".kagglehub-cache"
CACHE_DIR.mkdir(exist_ok=True)
os.environ["KAGGLEHUB_CACHE"] = str(CACHE_DIR)

import kagglehub  # noqa: E402  (import after KAGGLEHUB_CACHE is set, since it reads that env var at import time)
import pandas as pd  # noqa: E402

HANDLE = "karkavelrajaj/amazon-sales-dataset"
FILE = "amazon.csv"


def main() -> None:
    print(f"Downloading (or reusing cached) {HANDLE} into {CACHE_DIR} ...", file=sys.stderr)
    path = kagglehub.dataset_download(HANDLE)
    csv_path = Path(path) / FILE
    if not csv_path.is_file():
        csv_path = Path(path)
        if csv_path.is_file() and csv_path.name != FILE:
            pass
        else:
            raise SystemExit(f"Could not find {FILE} under {path}")
    print(f"Resolved CSV path: {csv_path}")

    df = pd.read_csv(csv_path)
    print(f"\nShape: {df.shape}")
    print(f"\nColumns ({len(df.columns)}): {list(df.columns)}")
    print(f"\nDtypes:\n{df.dtypes}")

    print("\n--- Distinct top-level `category` values (split on '|'), with counts ---")
    top_level = df["category"].astype(str).str.split("|").str[0]
    print(top_level.value_counts().to_string())

    print("\n--- Raw sample rows: review_id / review_title / review_content / user_id / user_name ---")
    sample = df[["product_id", "rating", "rating_count", "review_id", "review_title", "review_content", "user_id", "user_name"]].head(10)
    for _, row in sample.iterrows():
        print(f"\nproduct_id={row['product_id']!r}")
        print(f"  rating={row['rating']!r}  rating_count={row['rating_count']!r}")
        for col in ("review_id", "review_title", "user_id", "user_name"):
            segments = str(row[col]).split(",")
            print(f"  {col} ({len(segments)} comma-segments): {row[col]!r}")
        print(f"  review_content (full, untruncated): {row['review_content']!r}")

    print("\n--- Sample img_link values (for next.config.ts remotePatterns) ---")
    print(df["img_link"].dropna().head(5).to_string())

    print("\n--- Sample product_link values ---")
    print(df["product_link"].dropna().head(3).to_string())


if __name__ == "__main__":
    main()
