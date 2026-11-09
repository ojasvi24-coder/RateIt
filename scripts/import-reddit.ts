import "dotenv/config";
import { redditAdapter } from "../lib/ingestion/adapters/reddit";
import { runIngestion } from "../lib/ingestion/engine";

async function main() {
  const [postUrl, productId] = process.argv.slice(2);
  if (!postUrl || !productId) {
    console.error("Usage: npm run import:reddit -- <reddit-post-url> <rateit-product-slug>");
    process.exit(1);
  }

  if (!redditAdapter.isConfigured()) {
    console.error(
      "Reddit adapter is not configured. Set REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, and " +
        "REDDIT_USER_AGENT in .env.local. See README for app registration steps.",
    );
    process.exit(1);
  }

  const rows = await redditAdapter.fetchRaw({ postUrl, productId });
  const summary = await runIngestion("reddit", rows, { sourceRef: postUrl });
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
