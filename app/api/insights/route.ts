import { NextResponse } from "next/server";
import { rankProducts } from "@/lib/matching";
import type { PriorityKey } from "@/lib/types";

/**
 * Source-agnostic insight API. Takes a shopper's priorities and a list of candidate
 * product ids, returns ranked insights. This is the seam a browser extension (or any
 * other client) can call later instead of this website's own pages, without touching
 * the matching logic itself.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 400 });
  }

  const { productIds, priorities, customKeyword } = body as {
    productIds?: unknown;
    priorities?: unknown;
    customKeyword?: unknown;
  };

  if (!Array.isArray(productIds) || !productIds.every((id) => typeof id === "string")) {
    return NextResponse.json({ error: "productIds must be an array of strings." }, { status: 400 });
  }
  if (!Array.isArray(priorities) || !priorities.every((p) => typeof p === "string")) {
    return NextResponse.json({ error: "priorities must be an array of strings." }, { status: 400 });
  }
  if (customKeyword !== undefined && typeof customKeyword !== "string") {
    return NextResponse.json({ error: "customKeyword must be a string." }, { status: 400 });
  }

  const results = await rankProducts(
    productIds as string[],
    priorities as PriorityKey[],
    customKeyword as string | undefined,
  );

  return NextResponse.json({ results });
}
