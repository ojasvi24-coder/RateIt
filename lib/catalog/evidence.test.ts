import { describe, expect, it } from "vitest";
import { evidenceStrength, sortByEvidenceStrength, strongestReviews, type EvidenceInput } from "./evidence";

const review = (text: string, overrides: Partial<EvidenceInput> = {}): EvidenceInput => ({
  text,
  attributeMentions: [],
  qualityScore: null,
  verifiedPurchase: null,
  helpfulVotes: null,
  ...overrides,
});

const SUBSTANTIVE = "The battery lasts about 9 hours of video playback and charges fully in under two hours.";
const OTHER_SUBSTANTIVE = "My left earcup cracked after three months of daily use in a gym bag, otherwise the fit is fine.";
const GENERIC = "Great product, would buy again, highly recommend it to everyone.";

describe("evidenceStrength", () => {
  it("ranks a substantive review above a generic one, even a generic one with a high score", () => {
    expect(evidenceStrength(review(SUBSTANTIVE))).toBeGreaterThan(evidenceStrength(review(GENERIC, { qualityScore: 2 })));
  });

  it("ranks by quality score and attribute mentions within the same tier", () => {
    const plain = review(SUBSTANTIVE, { qualityScore: 1 });
    const better = review(OTHER_SUBSTANTIVE, { qualityScore: 1.5, attributeMentions: [{}, {}] });
    expect(evidenceStrength(better)).toBeGreaterThan(evidenceStrength(plain));
  });

  it("uses verified purchase and helpful votes only as tie-breakers", () => {
    const base = review(SUBSTANTIVE, { qualityScore: 1 });
    const supported = review(OTHER_SUBSTANTIVE, { qualityScore: 1, verifiedPurchase: true, helpfulVotes: 40 });
    const clearlyBetter = review(OTHER_SUBSTANTIVE, { qualityScore: 1.6 });
    expect(evidenceStrength(supported)).toBeGreaterThan(evidenceStrength(base));
    expect(evidenceStrength(clearlyBetter)).toBeGreaterThan(evidenceStrength(supported));
  });
});

describe("sortByEvidenceStrength / strongestReviews", () => {
  it("puts the strongest first and keeps incoming order for ties", () => {
    const a = review(SUBSTANTIVE);
    const b = review(OTHER_SUBSTANTIVE);
    const g = review(GENERIC);
    expect(sortByEvidenceStrength([g, a, b])).toEqual([a, b, g]);
    expect(strongestReviews([g, a, b], 2)).toEqual([a, b]);
  });
});
