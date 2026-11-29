export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;

  return (
    <div className="max-w-sm mx-auto px-4 py-16 flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-serif-heading">Admin access</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          Single shared token, not a real account system. See DECISIONS.md.
        </p>
      </div>
      {error && <p className="text-sm text-[var(--color-primary-dark)]">Incorrect token.</p>}
      <form method="POST" action="/api/admin/login" className="flex flex-col gap-3">
        <input type="hidden" name="next" value={next ?? "/admin"} />
        <label htmlFor="token" className="text-sm font-medium text-[var(--color-text)]">
          Admin token
        </label>
        <input
          id="token"
          name="token"
          type="password"
          required
          className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="rounded-full bg-[var(--color-ink)] text-[var(--color-bg)] px-6 py-3 text-sm font-medium self-start"
        >
          Sign in
        </button>
      </form>
    </div>
  );
}
