# Kaggle Amazon import worker (cloud-only)

Downloads from `cynthiarempel/amazon-us-customer-reviews-dataset` via `kagglehub`, parses
incrementally, and POSTs normalized batches to RateIt's own
`/api/admin/import/amazon-kaggle`. This directory is the only place in the RateIt project
allowed to call `kagglehub.dataset_download(...)` for real, and it must run in a cloud
job, never on a contributor's own machine, per the brief this was built against ("Do not
download or cache dataset files on my computer").

**Status as shipped: storage is disabled.** See `../../DECISIONS.md` for the research
finding: the official dataset this kind of mirror is typically drawn from has a Hugging
Face copy explicitly marked withdrawn by the data provider's own decision, and this
specific Kaggle listing's license could not be located to confirm otherwise. `--dry-run`
still works (it validates and reports counts, writing nothing); a real import will get a
clear 403 from RateIt until a human confirms rights and flips the `amazon_kaggle`
`SourceRule` row.

## What's real vs. what you must still do

**Real, working code**: `worker.py`, its 17 passing tests (mocked, no real Kaggle/network
calls), the Node-side receiving route and staging table, the Dockerfile, and this
workflow file. **Not done by this session, and never will be**: any actual deployment,
any real Kaggle download, any real cloud account/secret/spend. You do that yourself,
following the steps below.

## 1. Confirm the dataset and its schema first

This project could not locate `cynthiarempel/amazon-us-customer-reviews-dataset`'s own
Kaggle page via web search, so its exact file names, column names, and stated license are
unconfirmed here. Before any real import:

```bash
pip install -r requirements.txt
export KAGGLE_USERNAME=... KAGGLE_KEY=...   # from kaggle.com/settings -> API -> Create New Token
python worker.py inspect --file <exact-file-name-from-the-dataset-page>
```

This performs a real download of just that one file and prints its real column names —
**run this on your own machine or a cloud shell you control, with the understanding that
it is a real Kaggle download**, specifically to build an accurate `--column-map` JSON file
before a real `import` run. `DEFAULT_COLUMN_MAP` in `worker.py` is a labeled guess, not a
confirmed fact.

## 2. Deploy target: GitHub Actions (chosen as the concrete, zero-new-account option)

`.github/workflows/kaggle-amazon-import.yml` (repo root) runs this worker on a
GitHub-hosted runner — a real cloud machine, not your computer — triggered manually via
`workflow_dispatch`. Set these as repository secrets (Settings -> Secrets and variables ->
Actions):

| Secret | Value |
|---|---|
| `KAGGLE_USERNAME` | your Kaggle username |
| `KAGGLE_KEY` | your Kaggle API key |
| `RATEIT_URL` | your deployed RateIt URL (not localhost — a GitHub-hosted runner cannot reach your own machine) |
| `RATEIT_ADMIN_ACCESS_TOKEN` | the same `ADMIN_ACCESS_TOKEN` your RateIt deployment uses |

Then: Actions tab -> "Kaggle Amazon import" -> "Run workflow", fill in `file` and the
other inputs, run.

**Alternatives**, not built here, same shape: Fly.io Machines (`fly machines run`, same
Docker image, secrets via `fly secrets set`) or Google Cloud Run Jobs
(`gcloud run jobs create`, secrets via Secret Manager) — both one-shot container-job
platforms, which is the correct category for this (not a long-running service).

## 3. Running for real

```bash
python worker.py import \
  --file <file> \
  --column-map my-column-map.json \
  --limit 1000 --batch-size 100 \
  --dry-run            # drop this once you've reviewed a dry-run's output
```

A `--limit` of 1000 rows does **not** bound the download: `kagglehub.dataset_download`
fetches the whole named file. `check_file_size()` looks up that file's real size via the
`kaggle` package's metadata API before downloading, and refuses anything over
`--max-download-bytes` (default 2 GiB) or over 90% of the worker's free disk.

## 4. Resume and cleanup

Resume is server-side: `--resume` asks RateIt (`GET /api/admin/import/amazon-kaggle?file=...`)
for the next unimported row index for that file, so a stateless, ephemeral cloud job needs
no local state of its own. This skips re-*importing* already-stored rows (also re-checked
server-side via dedup, as a second safety net) but does **not** skip re-*downloading* the
file — the worker's local cache directory (`tempfile.mkdtemp`) is deleted at the end of
every run, success or failure, specifically so nothing lingers on a shared or reused
cloud instance. If your platform mounts a persistent volume and you set `KAGGLEHUB_CACHE`
to it yourself, re-download can be skipped too; that's a deliberate choice this worker
does not make for you, since a stray cached dataset file is exactly the kind of thing that
should not silently persist on a shared cloud instance.

## 5. Safety carried over from the rest of this project

Same ceiling as the streaming dataset importer: batches over 5,000 rows need
`--confirm-large-import`. No embeddings or LLM calls happen anywhere in this worker or in
the route it posts to — bulk import never triggers AI processing. No credentials or
dataset files are committed (check `../../.gitignore`).
