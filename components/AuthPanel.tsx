"use client";

import { useEffect, useState } from "react";

export type Mode = "closed" | "signin" | "signup";

/**
 * Optional account for reviews. Nothing on the site needs it: anyone can read, and write a
 * review anonymously. An account lets a reviewer edit or delete their review from any device and
 * show their name. The signed-in name comes from a signed cookie (no database query).
 */
export function AuthPanel({ onChange, defaultMode = "closed" }: { onChange?: (name: string | null) => void; defaultMode?: Mode }) {
  const [name, setName] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { user: { name: string } | null }) => {
        if (!live) return;
        setName(d.user?.name ?? null);
        onChange?.(d.user?.name ?? null);
        setLoaded(true);
      })
      .catch(() => live && setLoaded(true));
    return () => {
      live = false;
    };
    // onChange is a state setter from the parent; this must run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await fetch(mode === "signup" ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "signup" ? { email, password, displayName } : { email, password }),
      });
      const data = (await response.json()) as { user?: { name: string }; error?: string };
      if (!response.ok || !data.user) return setError(data.error ?? "Could not sign in. Try again.");
      // Reload so the page shows reviews as this account sees them (including "Your review").
      window.location.reload();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.reload();
  }

  if (!loaded) return null;

  if (name) {
    return (
      <p className="text-sm text-[var(--color-text-muted)] flex flex-wrap items-center gap-2">
        Signed in as <strong className="text-[var(--color-text)]">{name}</strong>
        <button type="button" onClick={signOut} disabled={busy} className="underline text-[var(--color-primary-dark)]">
          Sign out
        </button>
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-[var(--color-text-muted)]">
        Accounts are optional. Sign in to edit or delete your reviews from any device and show your name, or write a review anonymously.{" "}
        {mode === "closed" && (
          <>
            <button type="button" onClick={() => setMode("signin")} className="underline text-[var(--color-primary-dark)]">
              Sign in
            </button>
            {" or "}
            <button type="button" onClick={() => setMode("signup")} className="underline text-[var(--color-primary-dark)]">
              create an account
            </button>
            .
          </>
        )}
      </p>
      {mode !== "closed" && (
        <form onSubmit={submit} className="card p-4 flex flex-col gap-3" aria-label={mode === "signup" ? "Create an account" : "Sign in"} noValidate>
          {mode === "signup" && (
            <label className="flex flex-col gap-1 text-sm">
              Display name
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={30} autoComplete="nickname" className="rounded-[var(--radius-card)] border-2 border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] px-3 py-2" />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="rounded-[var(--radius-card)] border-2 border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] px-3 py-2" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Password {mode === "signup" && <span className="text-xs text-[var(--color-text-muted)]">(at least 8 characters)</span>}
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "signup" ? "new-password" : "current-password"} className="rounded-[var(--radius-card)] border-2 border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] px-3 py-2" />
          </label>
          {error && (
            <p role="alert" className="text-sm font-medium text-[var(--color-primary-dark)]">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className="btn-pop bg-[var(--color-primary-dark)] text-white px-5 py-2.5 text-sm disabled:opacity-60">
              {busy ? "Working..." : mode === "signup" ? "Create account" : "Sign in"}
            </button>
            <button type="button" onClick={() => setMode(mode === "signup" ? "signin" : "signup")} className="text-sm underline text-[var(--color-primary-dark)]">
              {mode === "signup" ? "I already have an account" : "Create an account instead"}
            </button>
            <button type="button" onClick={() => setMode("closed")} className="text-sm underline text-[var(--color-text-muted)]">
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
