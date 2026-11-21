"use client";

import { useRef, useState } from "react";
import type { CategoryId, Review } from "@/lib/types";
import { ReviewCard } from "@/components/ReviewCard";
import { AuthPanel } from "@/components/AuthPanel";
import { launchConfetti } from "@/lib/confetti";
import { ReviewCoach } from "@/components/ReviewCoach";
import { ReportReviewButton } from "@/components/ReportReviewButton";
import { isSubstantiveReview } from "@/lib/catalog/reviewSubstance";
import { formatRelativeDate } from "@/lib/format";

interface CommunityReview {
  id: string;
  rating: number;
  text: string;
  sourceName: string;
  createdAt: string;
  editedAt: string | null;
  mine: boolean;
  countsTowardComparisons: boolean;
  authorName: string | null;
}

/** Marks a short review (one that does not count toward comparisons or the AI). Detailed reviews carry no label. */
function ShortReviewChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)] px-2 py-0.5 text-xs font-semibold text-[var(--color-text-muted)]">
      Short review, not counted
    </span>
  );
}

const MIN_CHARS = 20;
const MAX_CHARS = 2000;

function Stars({ value }: { value: number }) {
  return (
    <span className="text-[var(--color-gold)]" role="img" aria-label={`${value} out of 5 stars`}>
      {"★".repeat(value)}
      <span className="text-[var(--color-border-strong)]">{"★".repeat(5 - value)}</span>
    </span>
  );
}

function StarInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-sm font-medium text-[var(--color-text)]">Your rating</legend>
      <div className="flex gap-1" role="radiogroup" aria-label="Star rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            onClick={() => onChange(n)}
            className={`w-11 h-11 rounded-full border-2 text-xl leading-none ${
              value >= n
                ? "border-[var(--color-ink)] bg-[var(--color-accent-warm)] text-[var(--color-ink)]"
                : "border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] text-[var(--color-text-muted)]"
            }`}
          >
            <span aria-hidden="true">★</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function ProductReviews({
  slug,
  category,
  cue,
  initialCommunity,
  communityHasMore,
  initialImported,
  importedHasMore,
}: {
  slug: string;
  category: CategoryId;
  cue: string;
  initialCommunity: CommunityReview[];
  communityHasMore: boolean;
  initialImported: Review[];
  importedHasMore: boolean;
}) {
  const [community, setCommunity] = useState(initialCommunity);
  const [communityMore, setCommunityMore] = useState(communityHasMore);
  const [communityPage, setCommunityPage] = useState(0);
  const [imported, setImported] = useState(initialImported);
  const [importedMore, setImportedMore] = useState(importedHasMore);
  const [importedPage, setImportedPage] = useState(0);
  const [stars, setStars] = useState<number | null>(null);
  const [loading, setLoading] = useState<"community" | "imported" | null>(null);

  const mine = community.find((r) => r.mine) ?? null;
  // Detailed reviews lead (unlabeled); short ones fold away behind one line.
  const detailedImported = imported.filter((r) => isSubstantiveReview(r.text));
  const shortImported = imported.filter((r) => !isSubstantiveReview(r.text));
  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [anonymous, setAnonymous] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function openForm() {
    setRating(mine?.rating ?? 0);
    setText(mine?.text ?? "");
    setAnonymous(mine ? mine.authorName === null : false);
    setError(null);
    setNotice(null);
    setConfirmDelete(false);
    setFormOpen(true);
    queueMicrotask(() => formRef.current?.querySelector("textarea")?.focus());
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (rating < 1) return setError("Choose a star rating from 1 to 5.");
    if (text.trim().length < MIN_CHARS) return setError(`Write at least ${MIN_CHARS} characters so others can learn from it.`);
    setSaving(true);
    try {
      const response = await fetch(mine ? `/api/products/${slug}/reviews/mine` : `/api/products/${slug}/reviews`, {
        method: mine ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, text, anonymous }),
      });
      const data = (await response.json()) as { review?: CommunityReview; error?: string };
      if (!response.ok || !data.review) return setError(data.error ?? "Could not save your review. Try again.");
      const saved = data.review;
      setCommunity((prev) => (mine ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev]));
      setFormOpen(false);
      if (!mine) launchConfetti();
      setNotice(
        saved.countsTowardComparisons
          ? mine ? "Your review was updated." : "Thanks! Your review is now on this page."
          : "Saved. It is public, but it will not count toward comparisons until it has more concrete detail, like what you used it for and how it held up.",
      );
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/products/${slug}/reviews/mine`, { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        return setError(data.error ?? "Could not delete your review.");
      }
      setCommunity((prev) => prev.filter((r) => !r.mine));
      setFormOpen(false);
      setConfirmDelete(false);
      setNotice("Your review was deleted.");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function loadMore(source: "community" | "imported") {
    setLoading(source);
    try {
      const page = (source === "community" ? communityPage : importedPage) + 1;
      const query = `?source=${source}&page=${page}${source === "imported" && stars ? `&stars=${stars}` : ""}`;
      const response = await fetch(`/api/products/${slug}/reviews${query}`);
      if (!response.ok) return;
      if (source === "community") {
        const data = (await response.json()) as { reviews: CommunityReview[]; hasMore: boolean };
        setCommunity((prev) => [...prev, ...data.reviews.filter((r) => !prev.some((p) => p.id === r.id))]);
        setCommunityMore(data.hasMore);
        setCommunityPage(page);
      } else {
        const data = (await response.json()) as { reviews: Review[]; hasMore: boolean };
        setImported((prev) => [...prev, ...data.reviews]);
        setImportedMore(data.hasMore);
        setImportedPage(page);
      }
    } finally {
      setLoading(null);
    }
  }

  async function filterStars(next: number | null) {
    setStars(next);
    setLoading("imported");
    try {
      const response = await fetch(`/api/products/${slug}/reviews?source=imported&page=0${next ? `&stars=${next}` : ""}`);
      if (!response.ok) return;
      const data = (await response.json()) as { reviews: Review[]; hasMore: boolean };
      setImported(data.reviews);
      setImportedMore(data.hasMore);
      setImportedPage(0);
    } finally {
      setLoading(null);
    }
  }

  return (
    <section aria-labelledby="reviews-heading" className="flex flex-col gap-5" id="reviews">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="reviews-heading" className="text-2xl font-serif-heading">
          Reviews
        </h2>
        <button type="button" onClick={openForm} className="btn-pop bg-[var(--color-primary-dark)] text-white px-5 py-2.5 text-sm" aria-expanded={formOpen}>
          {mine ? "Edit your review" : "Write a review"}
        </button>
      </div>

      <AuthPanel onChange={setAccountName} />

      {notice && (
        <p role="status" className="rounded-[var(--radius-card)] border-2 border-[var(--color-good)] bg-[var(--color-good-bg)] px-4 py-3 text-sm text-[var(--color-text)]">
          {notice}
        </p>
      )}

      {formOpen && (
        <form ref={formRef} onSubmit={submit} className="card p-5 flex flex-col gap-4" aria-label={mine ? "Edit your review" : "Write a review"} noValidate>
          <StarInput value={rating} onChange={setRating} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="review-text" className="text-sm font-medium text-[var(--color-text)]">
              Your review
            </label>
            <p id="review-cue" className="text-xs text-[var(--color-text-muted)]">
              Tip: {cue}
            </p>
            <textarea
              id="review-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_CHARS}
              rows={5}
              aria-describedby="review-cue review-count"
              className="w-full rounded-[var(--radius-card)] border-2 border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] px-3 py-2.5 text-sm"
              placeholder="What was it like to actually use?"
            />
            <p id="review-count" className="text-xs text-[var(--color-text-muted)]">
              {text.trim().length} / {MAX_CHARS} characters, at least {MIN_CHARS}
            </p>
          </div>
          <ReviewCoach text={text} />
          {error && (
            <p role="alert" className="text-sm font-medium text-[var(--color-primary-dark)]">
              {error}
            </p>
          )}
          {accountName && (
            <label className="flex items-start gap-2 text-sm text-[var(--color-text)]">
              <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="mt-1 h-4 w-4" />
              <span>Post anonymously (your name, {accountName}, is not shown, but you can still edit or delete it from your account)</span>
            </label>
          )}
          <p className="text-xs text-[var(--color-text-muted)]">
            Shown publicly as a Rate It community review, and used (without your name or email) to improve how RateIt matches and ranks products.{" "}
            {accountName
              ? "It belongs to your account, so you can edit or delete it from any device."
              : "You are not signed in, so it is tied to this browser: you can edit or delete it from here, and clearing cookies removes that ability."}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={saving} className="btn-pop bg-[var(--color-primary-dark)] text-white px-5 py-2.5 text-sm disabled:opacity-60">
              {saving ? "Saving..." : mine ? "Save changes" : "Post review"}
            </button>
            <button type="button" onClick={() => setFormOpen(false)} className="btn-pop bg-[var(--color-bg-raised)] px-5 py-2.5 text-sm text-[var(--color-text)]">
              Cancel
            </button>
            {mine && !confirmDelete && (
              <button type="button" onClick={() => setConfirmDelete(true)} className="text-sm underline text-[var(--color-primary-dark)] px-2">
                Delete my review
              </button>
            )}
            {mine && confirmDelete && (
              <span className="flex items-center gap-2 text-sm">
                Delete it for good?
                <button type="button" onClick={remove} disabled={saving} className="btn-pop bg-[var(--color-primary-dark)] text-white px-4 py-2 text-sm">
                  Yes, delete
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="underline">
                  Keep it
                </button>
              </span>
            )}
          </div>
        </form>
      )}

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide">
          Rate It community reviews ({community.length}
          {communityMore ? "+" : ""})
        </h3>
        {community.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">No community reviews yet. Be the first to share what it is like to use.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {community.map((r) => (
              <li key={r.id} className="rounded-[var(--radius-card)] border-2 border-[var(--color-ink)] bg-[var(--color-bg-raised)] p-4 flex flex-col gap-2" data-testid="community-review">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Stars value={r.rating} />
                  <span className="chip bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)] border-[var(--color-ink)]">Rate It community review</span>
                  <span className="text-xs font-semibold text-[var(--color-text)]">{r.authorName ?? "Anonymous"}</span>
                  {r.mine && <span className="chip border-[var(--color-ink)]">Your review</span>}
                  {!r.countsTowardComparisons && <ShortReviewChip />}
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {formatRelativeDate(r.createdAt)}
                    {r.editedAt ? " (edited)" : ""}
                  </span>
                </div>
                <p className="text-[var(--color-text)] whitespace-pre-line">{r.text}</p>
                {!r.mine && <ReportReviewButton reviewId={r.id} />}
              </li>
            ))}
          </ul>
        )}
        {communityMore && (
          <button type="button" onClick={() => loadMore("community")} disabled={loading === "community"} className="btn-pop self-start bg-[var(--color-bg-raised)] px-4 py-2 text-sm">
            {loading === "community" ? "Loading..." : "Show more community reviews"}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide">Imported reviews, strongest first</h3>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by star rating">
          {([null, 5, 4, 3, 2, 1] as (number | null)[]).map((key) => (
            <button
              key={key ?? "all"}
              type="button"
              aria-pressed={stars === key}
              onClick={() => filterStars(key)}
              className={`chip ${stars === key ? "border-[var(--color-primary)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]" : "text-[var(--color-text-muted)]"}`}
            >
              {key === null ? "All stars" : `${key} star${key === 1 ? "" : "s"}`}
            </button>
          ))}
        </div>
        {imported.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">{loading === "imported" ? "Loading..." : "No imported reviews at this star rating."}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {detailedImported.map((review) => (
                <ReviewCard key={review.id} review={review} category={category} />
              ))}
            </ul>
            {shortImported.length > 0 && (
              <details className="group rounded-[var(--radius-card)] border-2 border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] p-3">
                <summary className="cursor-pointer text-sm font-semibold text-[var(--color-text)]">
                  {shortImported.length} short review{shortImported.length === 1 ? "" : "s"}{" "}
                  <span className="font-normal text-[var(--color-text-muted)]">(less detail, shown for completeness)</span>
                </summary>
                <ul className="mt-3 flex flex-col gap-3">
                  {shortImported.map((review) => (
                    <ReviewCard key={review.id} review={review} category={category} badge={<ShortReviewChip />} />
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        {importedMore && (
          <button type="button" onClick={() => loadMore("imported")} disabled={loading === "imported"} className="btn-pop self-start bg-[var(--color-bg-raised)] px-4 py-2 text-sm">
            {loading === "imported" ? "Loading..." : "Show more reviews"}
          </button>
        )}
      </div>
    </section>
  );
}
