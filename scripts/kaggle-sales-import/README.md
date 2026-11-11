# Kaggle Amazon Sales Dataset import (local, non-commercial dev only)

Not the same dataset or policy as `workers/kaggle-amazon-import/` (that one is cloud-only,
a different Kaggle dataset, and storage is disabled pending rights clearance). This
directory downloads `karkavelrajaj/amazon-sales-dataset` locally, by explicit operator
instruction, for local non-commercial development only.

License: CC BY-NC-SA 4.0 (verified on the dataset's Kaggle page). NonCommercial permits
exactly this use (a local, non-commercial class-project dev environment) but does not
permit production or commercial deployment. See `DECISIONS.md` for the full writeup and
the `SourceRule` this import sets for `amazon_sales_kaggle`.

## Setup

```
cd scripts/kaggle-sales-import
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

Requires a Kaggle API token (`kaggle.json`, from kaggle.com/settings) available to
`kagglehub`, same as any other local Kaggle CLI use. Never commit `kaggle.json` (already
gitignored).

## Inspect (run first, before writing any real mapping logic)

```
python inspect_dataset.py
```

Downloads `amazon.csv` (4.74 MB) into a local, gitignored cache
(`.kagglehub-cache/`, reused on reruns) and prints its real shape, columns, distinct
top-level `category` values, raw sample rows (to confirm the real review-splitting
structure), and a sample `img_link` (to confirm the real image hostname). Never guesses
these facts; the Node importer's category map and image handling are built from this
output.

## Clearing the cache

```
rmdir /s /q .kagglehub-cache
```
(or `rm -rf .kagglehub-cache` in a POSIX shell / Git Bash).

## Import into RateIt's local dev database

See `scripts/import-kaggle-sales.ts` at the repo root and `npm run import:kaggle-sales --
--help`. That script shells out to this directory's Python environment once per run to
resolve the cached CSV path, then does all parsing/mapping/import in TypeScript.

## A note on this machine's TLS setup

If `pip install` fails with `CERTIFICATE_VERIFY_FAILED`, it's because Avast's Web/Mail
Shield re-signs all HTTPS traffic (including pypi.org) with a locally-generated root CA
that Windows trusts but Python's `pip`/`requests` do not by default. Fix: export that root
(`Cert:\LocalMachine\Root`, subject "Avast Web/Mail Shield Root") to a PEM file and set
`$env:REQUESTS_CA_BUNDLE` (and `CURL_CA_BUNDLE`) to its path before running `pip`/`python`.
A copy is already saved at `avast-root.pem` in this directory (gitignored).
