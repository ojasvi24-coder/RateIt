import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, decideActions, parseNote, type CheckRow } from "./listingChecks";

const options = { ...DEFAULT_OPTIONS, today: "2026-12-25" };
const row = (slug: string, note: CheckRow["note"], price: number | null = null): CheckRow => ({ slug, note, price });

describe("parseNote", () => {
  it("reads the plain notes and the ones with a detail", () => {
    expect(parseNote("ok")).toEqual({ note: "ok", detail: "" });
    expect(parseNote("title_mismatch: INLAND 16GB SDHC Flash Memory Card")).toEqual({ note: "title_mismatch", detail: "INLAND 16GB SDHC Flash Memory Card" });
    expect(parseNote("other: only a used offer: $110")).toEqual({ note: "other", detail: "only a used offer: $110" });
  });
  it("treats an unknown note as other, keeping the text", () => {
    expect(parseNote("page was weird")).toEqual({ note: "other", detail: "page was weird" });
  });
});

describe("decideActions", () => {
  const current = {
    a: { priceCents: 1000, handChecked: false },
    b: { priceCents: 1000, handChecked: true },
    c: { priceCents: 1000, handChecked: false },
  };

  it("saves a clearly read price and holds a big jump for a person", () => {
    const actions = decideActions([row("a", "ok", 12.5), row("c", "ok", 20)], current, {}, options);
    expect(actions[0]).toEqual({ kind: "set_price", slug: "a", cents: 1250, fromCents: 1000 });
    expect(actions[1]).toMatchObject({ kind: "hold_price", slug: "c", cents: 2000 });
  });

  it("does not rewrite a price that was already checked and has not changed", () => {
    expect(decideActions([row("b", "ok", 10)], current, {}, options)[0]).toMatchObject({ kind: "keep" });
  });

  it("hides a product whose page is not found, right away", () => {
    expect(decideActions([row("a", "not_found")], current, {}, options)[0]).toEqual({ kind: "hide", slug: "a", reason: "not_found" });
  });

  it("keeps an unavailable product the first time, and hides it only if still unavailable a month later", () => {
    expect(decideActions([row("a", "unavailable")], current, {}, options)[0]).toMatchObject({ kind: "keep" });
    const recent = { a: [{ note: "unavailable" as const, date: "2026-12-20" }] };
    expect(decideActions([row("a", "unavailable")], current, recent, options)[0]).toMatchObject({ kind: "keep" });
    const old = { a: [{ note: "unavailable" as const, date: "2026-11-21" }] };
    expect(decideActions([row("a", "unavailable")], current, old, options)[0]).toEqual({ kind: "hide", slug: "a", reason: "unavailable_again" });
  });

  it("an earlier ok check does not count as an earlier unavailable one", () => {
    const history = { a: [{ note: "ok" as const, date: "2026-11-01" }] };
    expect(decideActions([row("a", "unavailable")], current, history, options)[0]).toMatchObject({ kind: "keep" });
  });

  it("only hides a different-product page when asked to", () => {
    expect(decideActions([row("a", "title_mismatch")], current, {}, options)[0]).toMatchObject({ kind: "keep" });
    expect(decideActions([row("a", "title_mismatch")], current, {}, { ...options, hideMismatch: true })[0]).toEqual({ kind: "hide", slug: "a", reason: "different_product" });
  });

  it("only records the other outcomes", () => {
    for (const note of ["no_price_shown", "not_usd", "captcha", "other"] as const) {
      expect(decideActions([row("a", note)], current, {}, options)[0].kind).toBe("keep");
    }
  });
});
