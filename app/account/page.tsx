import type { Metadata } from "next";
import { AuthPanel, type Mode } from "@/components/AuthPanel";

export const metadata: Metadata = { title: "Your account: RateIt" };

/** Sign in or create an account. Optional: nothing on RateIt needs one. */
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  const start: Mode = mode === "signup" ? "signup" : "signin";
  return (
    <div className="max-w-md mx-auto px-4 py-10 flex flex-col gap-6">
      <div>
        <h1 className="text-4xl font-serif-heading">Your account</h1>
        <p className="mt-3 text-sm text-[var(--color-text)]">
          An account is optional. It lets you write reviews under your name, and edit or delete them from any device.
          You can always browse, compare and write a review anonymously without one.
        </p>
      </div>
      <AuthPanel defaultMode={start} />
    </div>
  );
}
