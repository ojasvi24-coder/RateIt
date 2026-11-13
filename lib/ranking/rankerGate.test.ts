import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isRankerActive, readRankerEvalResult, scoreWithRanker } from "./rankerGate";
import type { RankerFeatures } from "./features";

vi.mock("node:fs", () => ({ readFileSync: vi.fn() }));

const mockReadFileSync = readFileSync as unknown as ReturnType<typeof vi.fn>;

const ACTIVE_EVAL = {
  seed: 42,
  testFraction: 0.2,
  activationMargin: 0.05,
  totalPairs: 42,
  tiePairs: 0,
  trainPairs: 28,
  testPairs: 14,
  baselineAccuracy: 0.5,
  learnedAccuracy: 1.0,
  active: true,
};

const INACTIVE_EVAL = { ...ACTIVE_EVAL, active: false, learnedAccuracy: 0.5 };

const WEIGHTS = {
  featureOrder: ["priorityMatchScore", "meanQualityScore", "priceFitScore", "ratingAverage", "reviewCountConfidence"],
  coefficients: {
    priorityMatchScore: 1,
    meanQualityScore: 0.5,
    priceFitScore: 0.5,
    ratingAverage: 0.2,
    reviewCountConfidence: 0.1,
  },
  intercept: 0,
};

const FEATURES: RankerFeatures = {
  priorityMatchScore: 2,
  meanQualityScore: 1,
  priceFitScore: 1,
  ratingAverage: 4,
  reviewCountConfidence: 1,
};

describe("rankerGate", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mockReadFileSync.mockReset();
  });

  it("is inactive when RANKER_ACTIVE is unset, even if the eval result says active", () => {
    vi.stubEnv("RANKER_ACTIVE", undefined);
    mockReadFileSync.mockReturnValue(JSON.stringify(ACTIVE_EVAL));
    expect(isRankerActive()).toBe(false);
  });

  it("is inactive when RANKER_ACTIVE=true but the eval result says inactive", () => {
    vi.stubEnv("RANKER_ACTIVE", "true");
    mockReadFileSync.mockReturnValue(JSON.stringify(INACTIVE_EVAL));
    expect(isRankerActive()).toBe(false);
  });

  it("is active only when both RANKER_ACTIVE=true and the eval result says active", () => {
    vi.stubEnv("RANKER_ACTIVE", "true");
    mockReadFileSync.mockReturnValue(JSON.stringify(ACTIVE_EVAL));
    expect(isRankerActive()).toBe(true);
  });

  it("degrades to inactive, not a throw, when the eval file is missing", () => {
    vi.stubEnv("RANKER_ACTIVE", "true");
    mockReadFileSync.mockImplementation(() => {
      throw new Error("ENOENT");
    });
    expect(isRankerActive()).toBe(false);
    expect(readRankerEvalResult()).toBeNull();
  });

  it("scoreWithRanker returns null when inactive", () => {
    vi.stubEnv("RANKER_ACTIVE", undefined);
    mockReadFileSync.mockReturnValue(JSON.stringify(ACTIVE_EVAL));
    expect(scoreWithRanker(FEATURES)).toBeNull();
  });

  it("scoreWithRanker returns a real sigmoid score when active with valid weights", () => {
    vi.stubEnv("RANKER_ACTIVE", "true");
    mockReadFileSync.mockImplementation((filePath: string) => {
      if (String(filePath).includes("ranker-eval-results")) return JSON.stringify(ACTIVE_EVAL);
      return JSON.stringify(WEIGHTS);
    });
    const score = scoreWithRanker(FEATURES);
    expect(score).not.toBeNull();
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });

  it("scoreWithRanker returns null, not a throw, when the weights file is missing a feature", () => {
    vi.stubEnv("RANKER_ACTIVE", "true");
    const brokenWeights = { ...WEIGHTS, coefficients: { priorityMatchScore: 1 } };
    mockReadFileSync.mockImplementation((filePath: string) => {
      if (String(filePath).includes("ranker-eval-results")) return JSON.stringify(ACTIVE_EVAL);
      return JSON.stringify(brokenWeights);
    });
    expect(scoreWithRanker(FEATURES)).toBeNull();
  });
});
