"use client";

import { useState } from "react";

type Status = "idle" | "choosing" | "sending" | "sent" | "error";

const REASONS: { value: string; label: string }[] = [
  { value: "spam", label: "Spam or ads" },
  { value: "off_topic", label: "Not about this product" },
  { value: "abusive", label: "Rude or abusive" },
  { value: "seems_fake", label: "Seems fake" },
  { value: "other", label: "Something else" },
];

/**
 * "Report" on a community review. Opens a short list of reasons, sends one small report (see
 * app/api/review-report), and says thanks. It never hides the review by itself: an operator reads
 * the reports and decides.
 */
export function ReportReviewButton({ reviewId }: { reviewId: string }) {
  const [status, setStatus] = useState<Status>("idle");

  async function send(reason: string) {
    setStatus("sending");
    try {
      const response = await fetch("/api/review-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId, reason }),
      });
      setStatus(response.ok ? "sent" : "error");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <p role="status" className="text-xs font-semibold text-[var(--color-good)]">
        <span aria-hidden="true">✓ </span>Thanks. We will take a look.
      </p>
    );
  }
  if (status === "choosing" || status === "sending" || status === "error") {
    return (
      <div role="group" aria-label="Why are you reporting this review?" className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-semibold text-[var(--color-text)]">Why?</span>
        {REASONS.map((r) => (
          <button
            key={r.value}
            type="button"
            disabled={status === "sending"}
            onClick={() => send(r.value)}
            className="chip text-xs text-[var(--color-text)] hover:border-[var(--color-line)] disabled:opacity-60"
          >
            {r.label}
          </button>
        ))}
        <button type="button" onClick={() => setStatus("idle")} className="text-xs underline text-[var(--color-text-muted)]">
          Cancel
        </button>
        {status === "error" && (
          <span role="alert" className="text-xs text-[var(--color-primary-dark)]">
            Could not send. Try again.
          </span>
        )}
      </div>
    );
  }
  return (
    <button type="button" onClick={() => setStatus("choosing")} className="text-xs underline text-[var(--color-text-muted)] hover:text-[var(--color-primary-dark)]">
      Report this review
    </button>
  );
}
