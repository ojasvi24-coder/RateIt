import { beforeEach, describe, expect, it, vi } from "vitest";
import { APICallError, RetryError } from "ai";
import { FALLBACK_MODEL, PRIMARY_MODEL, cooldownMs, generateWithFallback, isRateLimitError, resetModelCooldowns, retryAfterSeconds } from "./llm";

const rateLimit = () =>
  new APICallError({ message: "rate limit", url: "x", requestBodyValues: {}, statusCode: 429 });
const wrapped = () => new RetryError({ message: "Failed after 3 attempts", reason: "maxRetriesExceeded", errors: [rateLimit()] });

beforeEach(() => resetModelCooldowns());

describe("isRateLimitError", () => {
  it("recognises a 429, a 413, and one wrapped in a retry error", () => {
    expect(isRateLimitError(rateLimit())).toBe(true);
    expect(isRateLimitError(new APICallError({ message: "big", url: "x", requestBodyValues: {}, statusCode: 413 }))).toBe(true);
    expect(isRateLimitError(wrapped())).toBe(true);
  });
  it("does not treat other errors as rate limits", () => {
    expect(isRateLimitError(new Error("boom"))).toBe(false);
    expect(isRateLimitError(new APICallError({ message: "bad", url: "x", requestBodyValues: {}, statusCode: 400 }))).toBe(false);
  });
});

describe("generateWithFallback", () => {
  it("uses the primary model when it works", async () => {
    const run = vi.fn().mockResolvedValue("ok");
    const out = await generateWithFallback(run);
    expect(out.modelId).toBe(PRIMARY_MODEL);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("falls back to the second model when the primary is rate limited", async () => {
    const run = vi.fn().mockRejectedValueOnce(wrapped()).mockResolvedValueOnce("from fallback");
    const out = await generateWithFallback(run);
    expect(out).toMatchObject({ value: "from fallback", modelId: FALLBACK_MODEL });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("skips a model that just reported a limit instead of retrying it", async () => {
    await generateWithFallback(vi.fn().mockRejectedValueOnce(rateLimit()).mockResolvedValueOnce("x"));
    const run = vi.fn().mockResolvedValue("y");
    const out = await generateWithFallback(run);
    expect(out.modelId).toBe(FALLBACK_MODEL);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("throws when every model is rate limited", async () => {
    const run = vi.fn().mockRejectedValue(rateLimit());
    await expect(generateWithFallback(run)).rejects.toBeInstanceOf(APICallError);
  });

  it("does not fall back on an error that another model would not fix", async () => {
    const run = vi.fn().mockRejectedValue(new Error("invalid request"));
    await expect(generateWithFallback(run)).rejects.toThrow("invalid request");
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("cooldown length", () => {
  const limited = (message: string, headers?: Record<string, string>) =>
    new APICallError({ message, url: "x", requestBodyValues: {}, statusCode: 429, responseHeaders: headers });

  it("reads the wait Groq asks for from its message or retry-after header", () => {
    expect(retryAfterSeconds(limited("Limit 200000. Please try again in 13m13.5s. Need more"))).toBeCloseTo(793.5);
    expect(retryAfterSeconds(limited("Please try again in 577ms"))).toBeNull();
    expect(retryAfterSeconds(limited("Please try again in 2h1m0s."))).toBe(7260);
    expect(retryAfterSeconds(limited("x", { "retry-after": "42" }))).toBe(42);
    expect(retryAfterSeconds(limited("nothing useful"))).toBeNull();
  });

  it("skips a model for about as long as it asked, within bounds", () => {
    expect(cooldownMs(limited("Please try again in 8.2s"))).toBe(9_200);
    expect(cooldownMs(limited("Please try again in 0.1s"))).toBe(5_000);
    expect(cooldownMs(limited("Please try again in 5h0m0s"))).toBe(30 * 60 * 1000);
    expect(cooldownMs(limited("unknown"))).toBe(5 * 60 * 1000);
  });
});
