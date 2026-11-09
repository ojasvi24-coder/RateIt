export default function AdminNotConfiguredPage() {
  return (
    <div className="max-w-md mx-auto px-4 py-16 flex flex-col gap-4">
      <h1 className="text-2xl font-serif-heading">Admin is not configured</h1>
      <p className="text-sm text-[var(--color-text)]">
        Set <code>ADMIN_ACCESS_TOKEN</code> in <code>.env.local</code> and restart the
        server to enable /admin (ingestion status and the manual import form).
      </p>
    </div>
  );
}
