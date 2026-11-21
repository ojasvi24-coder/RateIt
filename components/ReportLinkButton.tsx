"use client";

import { useState } from "react";

type Status = "idle" | "sending" | "sent" | "error";

/**
 * Sits under a Shop button. It always offers "Search Amazon instead", a plain search link built from
 * the product's brand and short name, so a Shop link that ends on a missing page never leaves the
 * shopper stuck. Beside it, "Link not working?" sends one small report (see app/api/link-report) so
 * an operator can check the listing and hide the product if Amazon has removed it. A report never
 * hides anything by itself.
 */
export function ReportLinkButton({ productId, searchTerm, className = "" }: { productId: string; searchTerm?: string; className?: string }) {
  const [status, setStatus] = useState<Status>("idle");

  async function report() {
    setStatus("sending");
    try {
      const response = await fetch("/api/link-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: productId }),
      });
      setStatus(response.ok ? "sent" : "error");
    } catch {
      setStatus("error");
    }
  }

  const searchLink = searchTerm ? (
    <a
      href={`https://www.amazon.com/s?k=${encodeURIComponent(searchTerm)}`}
      target="_blank"
      rel="noopener noreferrer"
      className="text-xs font-semibold underline text-[var(--color-blue)]"
    >
      Search Amazon instead
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : null;

  if (status === "sent") {
    return (
      <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${className}`}>
        <span className="font-semibold text-[var(--color-good)]">
          <span aria-hidden="true">✓ </span>Thanks. We will check this listing.
        </span>
        {searchLink}
      </div>
    );
  }
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      <button
        type="button"
        onClick={report}
        disabled={status === "sending"}
        className="text-xs underline text-[var(--color-text-muted)] hover:text-[var(--color-primary-dark)] disabled:opacity-60"
      >
        {status === "sending" ? "Sending..." : "Link not working?"}
      </button>
      {searchLink}
      {status === "error" && (
        <span role="alert" className="text-xs text-[var(--color-primary-dark)]">
          Could not send. Try again.
        </span>
      )}
    </div>
  );
}
