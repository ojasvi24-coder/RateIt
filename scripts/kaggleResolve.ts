import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KAGGLE_DIR = path.join(__dirname, "kaggle-sales-import");

/** Resolves (downloading via kagglehub if not already cached) the local directory a
 * public Kaggle dataset lives in. Shared by every local import script; see
 * scripts/kaggle-sales-import/README.md for the one-time setup and the machine-specific
 * Avast-cert workaround some corporate/antivirus TLS setups need for `pip`. */
export function resolveKaggleDatasetDir(handle: string): string {
  const venvPython = path.join(
    KAGGLE_DIR,
    process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python",
  );
  const output = execFileSync(venvPython, ["resolve_dataset.py", handle], {
    cwd: KAGGLE_DIR,
    encoding: "utf-8",
  });
  // resolve_dataset.py prints only the final path via a single print(), but on a fresh
  // (not yet cached) download kagglehub itself prints progress lines ("Downloading to
  // X.archive...", "Extracting files...") to stdout first. The real path is always the
  // last non-empty line; a cached-run response is just that one line already.
  const lines = output.trim().split(/\r?\n/).filter((line) => line.trim().length > 0);
  return lines[lines.length - 1].trim();
}
