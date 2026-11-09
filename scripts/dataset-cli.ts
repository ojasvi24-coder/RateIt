import "dotenv/config";
import { DATASET_SOURCES, getDatasetSource, type DatasetSourceId } from "../lib/datasets/sources";
import { checkDatasetAvailable } from "../lib/datasets/huggingface";
import {
  runDatasetImport,
  getDatasetImportStatus,
  DEFAULT_LIMIT,
  SAFETY_CEILING,
  DatasetSourceDisabledError,
} from "../lib/datasets/engine";
import { prisma } from "../lib/db";

/**
 * Terminal entry point for the streaming dataset importer. Real command syntax (npm
 * wraps argv after `--`):
 *   npm run dataset -- inspect --source imdb_dataset
 *   npm run dataset -- import --source imdb_dataset --limit 1000 --dry-run
 *   npm run dataset -- import --source imdb_dataset --limit 10000 --batch-size 500
 *   npm run dataset -- import --source imdb_dataset --resume
 *   npm run dataset -- status --source imdb_dataset
 * See README for exact setup and the honest per-source availability (most sources are
 * disabled; see DECISIONS.md for why).
 */

function parseFlags(argv: string[]) {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return flags;
}

function printUsage() {
  console.error(
    [
      "Usage: npm run dataset -- <inspect|import|status> --source <id> [options]",
      "",
      `Supported sources: ${Object.keys(DATASET_SOURCES).join(", ")}`,
      "",
      "import options:",
      `  --limit <n>            rows to process (default ${DEFAULT_LIMIT}, max ${SAFETY_CEILING} without --confirm-large-import)`,
      "  --batch-size <n>       DB write batch size (default 50)",
      "  --dry-run              stream and validate only; write nothing",
      "  --resume               continue from the last saved checkpoint for this source",
      "  --confirm-large-import required if --limit exceeds the safety ceiling",
    ].join("\n"),
  );
}

async function cmdInspect(source: DatasetSourceId) {
  const info = getDatasetSource(source);
  console.log(`Source: ${info.label} (${info.id})`);
  console.log(`Hugging Face dataset id: ${info.hfDatasetId ?? "(none verified)"}`);
  console.log(`Default config/split: ${info.defaultConfig ?? "n/a"} / ${info.defaultSplit ?? "n/a"}`);
  console.log(`Streamable via this importer: ${info.streamable ? "yes" : "no"}`);
  console.log(`Row kind: ${info.kind}`);
  console.log("");
  console.log(info.statusNote);

  if (info.streamable && info.hfDatasetId && info.defaultConfig) {
    console.log("");
    console.log("Live availability check against Hugging Face's datasets-server...");
    const result = await checkDatasetAvailable(info.hfDatasetId);
    console.log(result.available ? "Confirmed reachable right now." : `Not available: ${result.reason}`);
  }
}

async function cmdImport(source: DatasetSourceId, flags: Record<string, string | boolean>) {
  const limit = flags.limit ? Number(flags.limit) : undefined;
  const batchSize = flags["batch-size"] ? Number(flags["batch-size"]) : undefined;
  const dryRun = Boolean(flags["dry-run"]);
  const resume = Boolean(flags.resume);
  const confirmLargeImport = Boolean(flags["confirm-large-import"]);

  let stopRequested = false;
  const onSigint = () => {
    if (stopRequested) {
      console.error("\nForce-exiting without saving further progress.");
      process.exit(130);
    }
    stopRequested = true;
    console.error("\nInterrupt received: finishing the current batch, saving checkpoint, then stopping...");
  };
  process.on("SIGINT", onSigint);

  try {
    const summary = await runDatasetImport({
      source,
      limit,
      batchSize,
      dryRun,
      resume,
      confirmLargeImport,
      shouldStop: () => stopRequested,
      onProgress: (counts) =>
        console.log(
          `  processed=${counts.processed} imported=${counts.imported} duplicate=${counts.duplicate} ` +
            `failed=${counts.failed}`,
        ),
    });
    console.log("");
    console.log(JSON.stringify(summary, null, 2));
    if (summary.status === "failed") process.exitCode = 1;
  } finally {
    process.off("SIGINT", onSigint);
  }
}

async function cmdStatus(source: DatasetSourceId) {
  const { sourceInfo, runs, recordCount, checkpoint } = await getDatasetImportStatus(source);
  console.log(`Source: ${sourceInfo.label} (${sourceInfo.id})`);
  console.log(`Records stored: ${recordCount}`);
  console.log(`Checkpoint: ${checkpoint ? `offset ${checkpoint.lastOffset} (updated ${checkpoint.updatedAt.toISOString()})` : "none"}`);
  console.log("");
  console.log("Recent runs:");
  if (runs.length === 0) {
    console.log("  (none yet)");
  } else {
    for (const run of runs) {
      console.log(
        `  [${run.startedAt.toISOString()}] status=${run.status} found=${run.itemsFound} ` +
          `imported=${run.itemsImported} duplicate=${run.itemsDuplicate} failed=${run.itemsUnmatched}` +
          (run.errorMessage ? ` error="${run.errorMessage}"` : ""),
      );
    }
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  const source = flags.source as DatasetSourceId | undefined;

  if (!command || !["inspect", "import", "status"].includes(command)) {
    printUsage();
    process.exit(1);
  }
  if (!source || !(source in DATASET_SOURCES)) {
    console.error(`Missing or unknown --source. Supported: ${Object.keys(DATASET_SOURCES).join(", ")}`);
    process.exit(1);
  }

  if (command === "inspect") await cmdInspect(source);
  else if (command === "import") await cmdImport(source, flags);
  else if (command === "status") await cmdStatus(source);
}

main()
  .catch((error) => {
    if (error instanceof DatasetSourceDisabledError) {
      console.error(error.message);
    } else {
      console.error(error instanceof Error ? error.message : error);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
