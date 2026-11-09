import { redditAdapter } from "@/lib/ingestion/adapters/reddit";
import ManualImportForm from "@/components/admin/ManualImportForm";
import RedditImportForm from "@/components/admin/RedditImportForm";

// Reflects live env configuration (ADMIN gating, Reddit credentials); never prerender.
export const dynamic = "force-dynamic";

export default function AdminImportPage() {
  const configured = redditAdapter.isConfigured();
  const missingVars = ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET", "REDDIT_USER_AGENT"].filter(
    (name) => !process.env[name],
  );

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-serif-heading">Import reviews</h1>
        <p className="mt-2 text-sm text-[var(--color-text)]">
          Two real import paths: paste data directly, or pull from Reddit&apos;s official
          API. Neither ever substitutes invented reviews for a source this app cannot
          actually reach.
        </p>
      </div>

      <RedditImportForm configured={configured} missingVars={missingVars} />
      <ManualImportForm />
    </div>
  );
}
