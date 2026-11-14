import { APICallError, RetryError } from "ai";
import { groq } from "@ai-sdk/groq";

/**
 * Model choice and rate-limit handling for every LLM call in the app (product summary,
 * /ask, /compare). Groq's free tier gives each model its own daily token budget (200,000 for
 * the 120b model), and a handful of page views or one evaluation run can use it up; every
 * feature then reports "busy" until it refills at roughly 200 tokens a minute. So:
 *  - the primary model is used first;
 *  - when it is rate limited, the call is retried on a fallback model, then a last-resort one, which has a
 *    separate budget;
 *  - a model that just reported a limit is skipped for a few minutes, so the app does not
 *    keep sending requests it knows will fail (each costs latency, and a retry storm makes the
 *    limit last longer).
 * Override with GROQ_MODEL and GROQ_FALLBACK_MODEL. Set both to the same value to disable the
 * fallback.
 */

export const PRIMARY_MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";
export const FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL ?? "openai/gpt-oss-20b";
/** A last resort on a different model family, so it has its own daily budget. */
export const LAST_RESORT_MODEL = process.env.GROQ_LAST_RESORT_MODEL ?? "qwen/qwen3.8-27b";

const COOLDOWN_MS = 5 * 60 * 1000;
const cooldownUntil = new Map<string, number>();

/** True for a rate limit or too-large-request error, including one wrapped in the SDK's
 * retry error. */
export function isRateLimitError(error: unknown): boolean {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return APICallError.isInstance(cause) && (cause.statusCode === 429 || cause.statusCode === 413);
}

/** Seconds Groq says to wait, from the retry-after header or its "try again in 1m5.2s" message. */
export function retryAfterSeconds(error: unknown): number | null {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (!APICallError.isInstance(cause)) return null;
  const header = cause.responseHeaders?.["retry-after"];
  if (header && Number.isFinite(Number(header))) return Number(header);
  const match = /try again in (?:(\d+)h)?(?:(\d+)m(?![a-z]))?(?:([\d.]+)s)?/i.exec(cause.message ?? "");
  if (!match || (!match[1] && !match[2] && !match[3])) return null;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

/** How long to skip a model after a rate limit: what Groq asked for, within sane bounds. A
 * per-minute limit clears in seconds; a daily limit can take half an hour. */
export function cooldownMs(error: unknown): number {
  const seconds = retryAfterSeconds(error);
  if (seconds === null) return COOLDOWN_MS;
  return Math.min(30 * 60 * 1000, Math.max(5_000, Math.ceil(seconds * 1000) + 1_000));
}

export function resetModelCooldowns(): void {
  cooldownUntil.clear();
}

export type GroqModel = ReturnType<typeof groq>;

/**
 * Runs `run` with the primary model, falling back once on a rate limit. Returns the result
 * and which model produced it. Throws the last error if every available model fails; a
 * non-rate-limit error is thrown immediately (a bad request will not be fixed by another
 * model).
 */
export async function generateWithFallback<T>(
  run: (model: GroqModel, modelId: string) => Promise<T>,
): Promise<{ value: T; modelId: string }> {
  const candidates = [PRIMARY_MODEL];
  for (const id of [FALLBACK_MODEL, LAST_RESORT_MODEL]) if (!candidates.includes(id)) candidates.push(id);

  const now = Date.now();
  // Skip models in cooldown, but never skip everything: if all are cooling down, try the
  // one whose cooldown ends soonest.
  let usable = candidates.filter((id) => (cooldownUntil.get(id) ?? 0) <= now);
  if (usable.length === 0) {
    usable = [[...candidates].sort((a, b) => (cooldownUntil.get(a) ?? 0) - (cooldownUntil.get(b) ?? 0))[0]];
  }

  let lastError: unknown;
  for (const modelId of usable) {
    try {
      const value = await run(groq(modelId), modelId);
      return { value, modelId };
    } catch (error) {
      lastError = error;
      if (!isRateLimitError(error)) throw error;
      cooldownUntil.set(modelId, Date.now() + cooldownMs(error));
      console.error(`LLM model ${modelId} is rate limited; ${usable.length > 1 ? "trying the fallback" : "no fallback left"}`);
    }
  }
  throw lastError;
}
