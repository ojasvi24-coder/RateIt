"use client";

import { useState } from "react";

export default function FeedbackPage() {
  const [whatYouBought, setWhatYouBought] = useState("");
  const [whereYouResearched, setWhereYouResearched] = useState("");
  const [whatWasConfusing, setWhatWasConfusing] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus("sending");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatYouBought, whereYouResearched, whatWasConfusing }),
      });
      if (!res.ok) throw new Error("failed");
      setStatus("sent");
      setWhatYouBought("");
      setWhereYouResearched("");
      setWhatWasConfusing("");
    } catch {
      setStatus("error");
    }
  };

  return (
    <div className="max-w-xl mx-auto px-4 py-10 flex flex-col gap-6">
      <div>
        <h1 className="text-4xl font-serif-heading">Tell us about your last purchase</h1>
        <p className="mt-3 text-sm text-[var(--color-text)]">
          This is a class project. Your answers help us understand how shoppers actually
          research purchases, so we can test whether RateIt actually helps.
        </p>
      </div>

      {status === "sent" ? (
        <p className="text-sm text-[var(--color-good)] rounded-md border border-[var(--color-good)] bg-[var(--color-good-bg)] p-4">
          Thank you. Your response was saved.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <div>
            <label htmlFor="what-bought" className="block text-sm font-medium text-[var(--color-text)]">
              What did you buy?
            </label>
            <input
              id="what-bought"
              required
              value={whatYouBought}
              onChange={(e) => setWhatYouBought(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="where-researched" className="block text-sm font-medium text-[var(--color-text)]">
              Where did you research it?
            </label>
            <input
              id="where-researched"
              required
              value={whereYouResearched}
              onChange={(e) => setWhereYouResearched(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="what-confusing" className="block text-sm font-medium text-[var(--color-text)]">
              What was confusing or frustrating about that research?
            </label>
            <textarea
              id="what-confusing"
              required
              rows={4}
              value={whatWasConfusing}
              onChange={(e) => setWhatWasConfusing(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-3 py-2 text-sm"
            />
          </div>

          {status === "error" && (
            <p className="text-sm text-[var(--color-primary-dark)]">
              Something went wrong saving your response. Please try again.
            </p>
          )}

          <button
            type="submit"
            disabled={status === "sending"}
            className="rounded-full bg-[var(--color-primary-dark)] text-white px-6 py-3 text-sm font-medium self-start disabled:opacity-60"
          >
            {status === "sending" ? "Sending..." : "Send"}
          </button>
        </form>
      )}
    </div>
  );
}
