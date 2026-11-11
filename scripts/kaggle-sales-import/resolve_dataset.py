#!/usr/bin/env python3
"""
Generic resolver: downloads (or reuses the cached copy of) any public Kaggle dataset and
prints its local directory path. Shared by every local importer script in scripts/, so
there is one cache and one Avast-cert workaround (see README.md) instead of one per
dataset. Usage: python resolve_dataset.py <kaggle-handle>
"""

import os
import sys
from pathlib import Path

CACHE_DIR = Path(__file__).parent / ".kagglehub-cache"
CACHE_DIR.mkdir(exist_ok=True)
os.environ["KAGGLEHUB_CACHE"] = str(CACHE_DIR)

import kagglehub  # noqa: E402


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python resolve_dataset.py <kaggle-handle>")
    handle = sys.argv[1]
    path = kagglehub.dataset_download(handle)
    print(path)


if __name__ == "__main__":
    main()
