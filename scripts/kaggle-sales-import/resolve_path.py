#!/usr/bin/env python3
"""
Prints the local path to amazon.csv, reusing kagglehub's cache (near-instant if
inspect_dataset.py or a prior import already downloaded it). Called once per run by
scripts/import-kaggle-sales.ts; prints only the path, nothing else, to stdout.
"""

import os
import sys
from pathlib import Path

CACHE_DIR = Path(__file__).parent / ".kagglehub-cache"
CACHE_DIR.mkdir(exist_ok=True)
os.environ["KAGGLEHUB_CACHE"] = str(CACHE_DIR)

import kagglehub  # noqa: E402

HANDLE = "karkavelrajaj/amazon-sales-dataset"
FILE = "amazon.csv"


def main() -> None:
    path = kagglehub.dataset_download(HANDLE)
    csv_path = Path(path) / FILE
    if not csv_path.is_file():
        raise SystemExit(f"Could not find {FILE} under {path}")
    print(str(csv_path))


if __name__ == "__main__":
    main()
