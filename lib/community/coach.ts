import { whyInsubstantial, type InsubstantialReason } from "@/lib/catalog/reviewSubstance";

/**
 * Live feedback while someone writes a review. It nudges toward a more useful review (what you
 * used it for, how long, a concrete detail, a downside) and says whether the review will count
 * toward comparisons and the AI. It never blocks posting and never rewards length for its own
 * sake: a short, specific review scores the same as a long one. Pure and tested; the same
 * substance rule the server uses decides "will count".
 */

export interface CoachCheck {
  id: "purpose" | "duration" | "detail" | "downside";
  label: string;
  met: boolean;
}

export interface CoachResult {
  checks: CoachCheck[];
  /** How many of the four checks are met. */
  met: number;
  /** True when the server's substance rule would count this review. */
  counts: boolean;
  /** One short, specific next step, or null when the review already counts and covers the basics. */
  nudge: string | null;
}

const PURPOSE = /\b(i use[ds]?|using it|bought (it|this) for|for (my|a|the|work|school|travel|gaming|cooking|running|commut\w*)|while (i|we)|during|every (day|morning|night)|on (my|the) (commute|flight|trip|run)|at (my )?(work|home|gym|school|office)|commut\w*|workouts?|trips?|flights?)\b/i;
const DURATION = /\b((\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|few|several|couple( of)?)\s*(days?|weeks?|months?|years?|hours?)|daily|every day|since (i|the|last|january|february|march|april|may|june|july|august|september|october|november|december))\b/i;
const DOWNSIDE = /\b(but|however|although|except|wish|only (lasts?|works?|fits?)|problem|issue|downside|drawback|con\b|cons\b|broke|stopped|too (small|big|loud|heavy|tight|loose)|doesn'?t|isn'?t|wasn'?t|didn'?t|nothing (bad|negative|wrong)|no (complaints|issues|problems))\b/i;

const NUDGE_FOR: Record<InsubstantialReason, string> = {
  empty: "Start with what you used it for.",
  too_short: "Add a few more sentences. What you used it for helps most.",
  spam: "Take out links and contact details.",
  shipping_only: "Tell us about the product itself, not delivery or packaging.",
  generic_praise: "Say what was good: how long the battery lasted, how it fit, what it did well.",
  no_concrete_detail: "Add one concrete detail: a number, a length of time, or what you used it for.",
};

export function coachReview(rawText: string): CoachResult {
  const text = rawText.trim();
  const reason = whyInsubstantial(text);
  const checks: CoachCheck[] = [
    { id: "purpose", label: "What you used it for", met: PURPOSE.test(text) },
    { id: "duration", label: "How long you have used it", met: DURATION.test(text) },
    { id: "detail", label: "A concrete detail", met: reason === null },
    { id: "downside", label: "A downside, or that you found none", met: DOWNSIDE.test(text) },
  ];
  const met = checks.filter((c) => c.met).length;

  let nudge: string | null = null;
  if (text.length === 0) nudge = NUDGE_FOR.empty;
  else if (reason) nudge = NUDGE_FOR[reason];
  else {
    const next = checks.find((c) => !c.met);
    if (next?.id === "purpose") nudge = "Nice detail. Add what you used it for.";
    else if (next?.id === "duration") nudge = "Add how long you have used it, even roughly.";
    else if (next?.id === "downside") nudge = "Add one thing that could be better, or say you found nothing.";
  }
  return { checks, met, counts: reason === null, nudge };
}
