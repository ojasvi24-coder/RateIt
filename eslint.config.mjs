import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Python venvs under scripts/ (e.g. kaggle-sales-import, ranker-train) are local,
    // gitignored tooling, not this project's code; some installed packages (scikit-learn)
    // vendor their own .js files that would otherwise get linted as if they were ours.
    "**/.venv/**",
  ]),
]);

export default eslintConfig;
