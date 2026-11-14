import { NextResponse } from "next/server";
import { measureQueries } from "@/lib/dbStats";
import { answerProductQuestion, validateAskRequest } from "@/lib/assistant/productAsk";
import { SlidingWindowLimiter } from "@/lib/community/rateLimit";

export const runtime = "nodejs";

/** Answers cost model tokens, so a client address gets 20 questions per 10 minutes. A cached
 * answer is free, but the limit applies to every request so the endpoint cannot be used to probe. */
const askLimiter = new SlidingWindowLimiter(20, 10 * 60 * 1000);

/**
 * Ask RateIt: one question about one to three specific products. Runs only when a shopper asks.
 * `X-DB-Queries` reports how many SQL statements the request sent (0 on a cache hit).
 */
export async function POST(request: Request) {
  const address = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const limit = askLimiter.check(address);
  if (!limit.allowed) {
    return NextResponse.json({ error: "You have asked a lot of questions. Try again in a few minutes." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const valid = validateAskRequest(body);
  if (!valid.ok) return NextResponse.json({ error: valid.message }, { status: 400 });

  const { result, statements } = await measureQueries(() => answerProductQuestion(valid.value));
  const headers = { "X-DB-Queries": String(statements) };

  if (result.ok) return NextResponse.json({ answer: result.answer, cached: result.cached }, { headers });

  const { failure } = result;
  switch (failure.code) {
    case "not_configured":
      return NextResponse.json({ error: "The AI assistant is not configured on this server.", code: failure.code }, { status: 503, headers });
    case "bad_request":
      return NextResponse.json({ error: failure.message, code: failure.code }, { status: 400, headers });
    case "unavailable":
      return NextResponse.json({ error: "One or more of these products can no longer be asked about.", code: failure.code, slugs: failure.slugs }, { status: 409, headers });
    case "llm_failed":
      return NextResponse.json(
        {
          error: failure.busy ? "The assistant is busy right now. Try again in a moment." : "The assistant could not answer that right now.",
          code: failure.code,
          busy: failure.busy,
        },
        { status: failure.busy ? 429 : 502, headers },
      );
  }
}
