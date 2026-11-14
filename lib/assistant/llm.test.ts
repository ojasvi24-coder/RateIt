import { beforeEach, describe, expect, it, vi } from "vitest";
import { APICallError, RetryError } from "ai";
import { FALLBACK_MODEL, PRIMARY_MODEL, generateWithFallback, isRateLimitError, resetModelCooldowns } from "./llm";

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
