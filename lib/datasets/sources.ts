/**
 * Registry of the four dataset sources named in this project's streaming-importer brief.
 * Each entry's `streamable` and `displayAllowed`/`aiProcessingAllowed` reflect research
 * actually performed against live hosts and search results on the date in each note below,
 * not assumptions. See DECISIONS.md for the full writeup and citations. Never invent a
 * Hugging Face dataset id: every `hfDatasetId` here is a real, verified repo that was
 * checked to exist; a source with no verified id is left `hfDatasetId: null`.
 */

export type DatasetSourceId = "amazon_dataset" | "yelp" | "google_local" | "imdb_dataset";

export interface DatasetSourceInfo {
  id: DatasetSourceId;
  label: string;
  hfDatasetId: string | null;
  defaultConfig: string | null;
  defaultSplit: string | null;
  /** Whether lib/datasets/huggingface.ts's streaming path can actually reach this dataset
   * right now. False means the adapter is structurally disabled, not just unconfigured. */
  streamable: boolean;
  /** Human-readable reason, always set when streamable is false or when true but with a
   * caveat worth surfacing in `dataset inspect`. */
  statusNote: string;
  /** What kind of row this produces, for the importer to route correctly. */
  kind: "product_review" | "business_review" | "movie_sentiment";
}

export const DATASET_SOURCES: Record<DatasetSourceId, DatasetSourceInfo> = {
  amazon_dataset: {
    id: "amazon_dataset",
    label: "Amazon US Customer Reviews (McAuley-Lab/Amazon-Reviews-2023)",
    hfDatasetId: "McAuley-Lab/Amazon-Reviews-2023",
    defaultConfig: "raw_review_All_Beauty",
    defaultSplit: "full",
    streamable: false,
    statusNote:
      "Verified 2026-11-07: this dataset requires a custom Python loading script " +
      "(trust_remote_code=True) and has no Parquet export, so Hugging Face's datasets-server " +
      "REST API cannot serve it (/splits returns \"doesn't support this dataset because it runs " +
      "arbitrary Python code\"; /rows returns 404). This project's streaming importer only reads " +
      "Parquet-backed datasets through datasets-server or direct HTTP+gzip streaming, never " +
      "Python loading scripts (per CLAUDE.md's \"keep dependencies lean\" rule and this brief's " +
      "own ban on executing untrusted remote dataset code). The Kaggle mirror named in the brief " +
      "(cynthiarempel/amazon-us-customer-reviews-dataset) is an older, different dataset (the 2015 " +
      "Amazon product data snapshot, not McAuley-Lab 2023) with no confirmed commercial license " +
      "either way. The maintainers themselves state in a Hugging Face discussion that they are " +
      "\"not in a position to assign a license\" and the data is \"made available primarily for " +
      "research purposes\" (no formal license at all). Disabled: no supported streaming route, " +
      "and no license supporting production display or AI processing even if one existed.",
    kind: "product_review",
  },
  yelp: {
    id: "yelp",
    label: "Yelp Open Dataset",
    hfDatasetId: null,
    defaultConfig: null,
    defaultSplit: null,
    streamable: false,
    statusNote:
      "Verified 2026-11-07: the real Yelp Open Dataset (business/review/user/checkin JSON) is " +
      "distributed only from business.yelp.com/data/resources under Yelp's own Dataset User " +
      "Agreement, which a secondary legal summary (Mayer Brown, Nov 2024) reports as prohibiting " +
      "commercial use. No official Yelp organization account exists on Hugging Face; every " +
      "Hugging Face repo found searching \"yelp\" is a third-party upload (classification-task " +
      "derivatives like yelp_review_full/yelp_polarity, or re-uploads carrying a self-applied " +
      "license tag such as apache-2.0 or mit that the uploader has no apparent authority to grant, " +
      "since they do not own the underlying data). Per this brief's own rule, a mirror does not " +
      "grant new redistribution rights, and this project will not treat a self-relicensed mirror " +
      "as authoritative. Disabled: no rights-clear source identified; would require Yelp's direct " +
      "dataset download plus accepting their Dataset User Agreement, and even then the " +
      "agreement's reported commercial-use restriction would block production display for a " +
      "product that is becoming a startup, not purely academic research.",
    kind: "business_review",
  },
  google_local: {
    id: "google_local",
    label: "Google Local Reviews (McAuley Lab)",
    hfDatasetId: null,
    defaultConfig: null,
    defaultSplit: null,
    streamable: false,
    statusNote:
      "Verified 2026-11-07: the original dataset is hosted on McAuley Lab's own UCSD page " +
      "(cseweb.ucsd.edu / mcauleylab.ucsd.edu), not an official Hugging Face account. The only " +
      "Hugging Face hit for \"google local\" review data is a third-party repo, TGB-Seq/GoogleLocal, " +
      "which repackages it as temporal-graph-benchmark node/edge feature arrays (.npy) plus one " +
      "CSV, with no license tag at all and no Parquet/datasets-server support (is-valid reports " +
      "viewer=false). This is not the original dataset in a form this importer could stream or " +
      "verify rights for. Disabled: no verified streaming route and no confirmed license for " +
      "storage, display, or AI processing.",
    kind: "business_review",
  },
  imdb_dataset: {
    id: "imdb_dataset",
    label: "IMDb movie review sentiment (Stanford Large Movie Review Dataset)",
    hfDatasetId: "stanfordnlp/imdb",
    defaultConfig: "plain_text",
    defaultSplit: "test",
    streamable: true,
    statusNote:
      "Verified 2026-11-07: real, reachable, and live-tested. hfDatasetId stanfordnlp/imdb is a " +
      "Parquet-backed mirror of Maas et al.'s 2011 ACL dataset; datasets-server's /rows endpoint " +
      "returned real rows on a direct test call. License is formally unclear (Hugging Face tags " +
      "it \"other\"; the original Stanford page states no license terms beyond asking for a paper " +
      "citation), so this project treats it as research/evaluation-only, consistent with this " +
      "brief's own instruction to use IMDb \"for permitted evaluation... not to inflate product " +
      "review counts.\" Kept structurally separate from the Product/Review model: rows land only " +
      "in DatasetImportRecord with sentimentLabel preserved as the literal \"neg\"/\"pos\" string, " +
      "never converted into a star rating, and are not wired into product pages, /ask, or " +
      "/compare. SourceRule for imdb_dataset sets displayAllowed=false and aiProcessingAllowed=" +
      "false for exactly this reason: streamable does not imply display-permitted.",
    kind: "movie_sentiment",
  },
};

export function getDatasetSource(id: string): DatasetSourceInfo {
  const source = DATASET_SOURCES[id as DatasetSourceId];
  if (!source) {
    throw new Error(
      `Unknown dataset source "${id}". Supported: ${Object.keys(DATASET_SOURCES).join(", ")}.`,
    );
  }
  return source;
}
