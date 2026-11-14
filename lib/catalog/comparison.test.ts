import { describe, expect, it } from "vitest";
import { selectComparisonExcerpts, truncateExcerpt, type ExcerptCandidate } from "./comparison";
import { metaSpecs, normalize2018Row } from "@/lib/datasets/amazonEnrich";

const SUBSTANTIVE = [
  "The battery lasts about 9 hours of video playback and charges fully in under two hours.",
  "My left earcup cracked after three months of daily use in a gym bag, otherwise the fit is fine.",
  "Connecting over bluetooth took ten seconds and the signal stayed stable across my whole apartment.",
  "The screen is bright enough outdoors but the speaker volume tops out lower than my old model.",
  "After two weeks of commuting the cushion still feels comfortable and the noise cancelling works.",
  "Setup took five minutes, the cable is long enough, and the microphone sounds clear on calls.",
  "The hinge feels sturdy and the keyboard keys have a comfortable, quiet typing feel after a month.",
];

const candidate = (id: string, text: string, extra: Partial<ExcerptCandidate> = {}): ExcerptCandidate => ({
  id,
  text,
  rating: 4,
  ratingScale: 5,
  sourceType: "marketplace",
  verifiedPurchase: null,
  helpfulVotes: null,
  qualityScore: null,
  attributeMentions: [],
  ...extra,
});

describe("selectComparisonExcerpts", () => {
  it("prefers reviews that mention the shopper's priority attributes", () => {
    const reviews = SUBSTANTIVE.map((t, i) => candidate(`r${i}`, t, i === 4 ? { attributeMentions: [{ attribute: "battery", polarity: "positive" }] } : {}));
    const picked = selectComparisonExcerpts(reviews, new Set(["battery"]), 3);
    expect(picked[0].id).toBe("r4");
    expect(picked).toHaveLength(3);
  });

  it("falls back to the strongest substantive reviews when none mention the priority", () => {
    const reviews = SUBSTANTIVE.map((t, i) => candidate(`r${i}`, t));
    const picked = selectComparisonExcerpts(reviews, new Set(["battery"]));
    expect(picked.length).toBe(5);
  });

  it("drops insubstantial and duplicate reviews", () => {
    const picked = selectComparisonExcerpts(
      [candidate("a", SUBSTANTIVE[0]), candidate("b", SUBSTANTIVE[0].toUpperCase()), candidate("c", "Great product, love it"), candidate("d", SUBSTANTIVE[1])],
      new Set(),
    );
    expect(picked.map((p) => p.id).sort()).toEqual(["a", "d"]);
  });

  it("keeps one low-rated review so the model sees a real drawback", () => {
    const reviews = SUBSTANTIVE.map((t, i) => candidate(`r${i}`, t, { rating: i === 6 ? 1 : 5, qualityScore: i === 6 ? 0.5 : 1.5 }));
    const picked = selectComparisonExcerpts(reviews, new Set(), 3);
    expect(picked.some((p) => p.id === "r6")).toBe(true);
  });
});

describe("truncateExcerpt", () => {
  it("collapses whitespace and trims long text", () => {
    expect(truncateExcerpt("a   b\n c")).toBe("a b c");
    expect(truncateExcerpt("x".repeat(400), 100)).toHaveLength(103);
  });
});

describe("metaSpecs", () => {
  it("keeps real specs and drops bookkeeping and long values", () => {
    const specs = metaSpecs({
      parent_asin: "B000000001",
      details: {
        "Item model number": "XM4-2020",
        "Best Sellers Rank": "{'Electronics': 12}",
        "Date First Available": "May 29, 2020",
        Batteries: "1 Lithium Ion batteries required.",
        "Long one": "x".repeat(200),
        Flag: "true",
      },
    });
    expect(specs).toEqual({ "Item model number": "XM4-2020", Batteries: "1 Lithium Ion batteries required." });
  });
});

describe("normalize2018Row", () => {
  it("maps the 2018 release into the shared shape, with seconds converted to milliseconds", () => {
    const row = normalize2018Row({ asin: "B000000001", overall: 4, vote: "1,203", verified: true, reviewerID: "U1", reviewText: "text", unixReviewTime: 1500000000 });
    expect(row).toMatchObject({ parent_asin: "B000000001", asin: "B000000001", rating: 4, helpful_vote: 1203, verified_purchase: true, user_id: "U1", timestamp: 1500000000000 });
  });

  it("treats a missing vote as zero", () => {
    expect(normalize2018Row({ asin: "B000000001", reviewText: "t" }).helpful_vote).toBe(0);
  });
});
