/**
 * What to do with the results of checking Amazon listings by hand (or with a browser assistant in
 * the owner's own browser). Pure and tested; scripts/catalog-apply-checks.ts feeds it and applies
 * the result. The policy, in plain words:
 *
 *   - a price that was read clearly is saved, unless it moved by more than 40%, in which case it is
 *     held for a person to look at;
 *   - "page not found" hides the product (the Shop link is broken);
 *   - "currently unavailable" keeps the product, since the listing exists and is often temporary,
 *     but a product still unavailable on a re-check a month or more later is hidden;
 *   - a page showing a different product is recorded and only hidden when the owner asks for it;
 *   - every check is recorded with its date, so the next one can compare.
 */

export type CheckNote = "ok" | "unavailable" | "no_price_shown" | "not_found" | "title_mismatch" | "not_usd" | "captcha" | "other";

const KNOWN: CheckNote[] = ["ok", "unavailable", "no_price_shown", "not_found", "title_mismatch", "not_usd", "captcha", "other"];

/** "title_mismatch: <title seen>" and "other: <reason>" carry a detail after the colon. */
export function parseNote(raw: string): { note: CheckNote; detail: string } {
  const text = raw.trim();
  const [head, ...rest] = text.split(":");
  const key = head.trim().toLowerCase() as CheckNote;
  if (KNOWN.includes(key)) return { note: key, detail: rest.join(":").trim() };
  return { note: "other", detail: text };
}

export interface CheckRow {
  slug: string;
  /** Dollars, or null when no price was read. */
  price: number | null;
  note: CheckNote;
}

export interface CurrentState {
  priceCents: number | null;
  handChecked: boolean;
}

export interface PriorCheck {
  note: CheckNote;
  /** YYYY-MM-DD. */
  date: string;
}

export type Action =
  | { kind: "set_price"; slug: string; cents: number; fromCents: number | null }
  | { kind: "hold_price"; slug: string; cents: number; fromCents: number | null; reason: string }
  | { kind: "hide"; slug: string; reason: "not_found" | "unavailable_again" | "different_product" }
  | { kind: "keep"; slug: string; reason: string };

export interface Options {
  /** YYYY-MM-DD, today. */
  today: string;
  /** Largest price change applied without a person looking, as a fraction (0.4 is 40%). */
  maxChange: number;
  /** Hide products whose page shows a different product. Off by default. */
  hideMismatch: boolean;
  /** How many days must pass before a second "unavailable" hides a product. */
  recheckDays: number;
}

export const DEFAULT_OPTIONS: Omit<Options, "today"> = { maxChange: 0.4, hideMismatch: false, recheckDays: 30 };

function daysBetween(from: string, to: string): number {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function decideActions(
  rows: CheckRow[],
  current: Record<string, CurrentState | undefined>,
  history: Record<string, PriorCheck[] | undefined>,
  options: Options,
): Action[] {
  return rows.map((row): Action => {
    const state = current[row.slug];
    switch (row.note) {
      case "ok": {
        if (row.price === null || !(row.price > 0)) return { kind: "keep", slug: row.slug, reason: "ok but no price was given" };
        const cents = Math.round(row.price * 100);
        const from = state?.priceCents ?? null;
        if (from !== null && from > 0 && Math.abs(cents - from) / from > options.maxChange) {
          return { kind: "hold_price", slug: row.slug, cents, fromCents: from, reason: `changed by ${Math.round(((cents - from) / from) * 100)}%` };
        }
        if (from === cents && state?.handChecked) return { kind: "keep", slug: row.slug, reason: "price already checked and unchanged" };
        return { kind: "set_price", slug: row.slug, cents, fromCents: from };
      }
      case "not_found":
        return { kind: "hide", slug: row.slug, reason: "not_found" };
      case "title_mismatch":
        return options.hideMismatch ? { kind: "hide", slug: row.slug, reason: "different_product" } : { kind: "keep", slug: row.slug, reason: "page shows a different product or variant (recorded)" };
      case "unavailable": {
        const earlier = (history[row.slug] ?? []).find((c) => c.note === "unavailable" && daysBetween(c.date, options.today) >= options.recheckDays);
        return earlier
          ? { kind: "hide", slug: row.slug, reason: "unavailable_again" }
          : { kind: "keep", slug: row.slug, reason: "currently unavailable (recorded; re-check in a month)" };
      }
      default:
        return { kind: "keep", slug: row.slug, reason: `${row.note} (recorded)` };
    }
  });
}
