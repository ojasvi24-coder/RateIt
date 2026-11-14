import "server-only";
import { prisma } from "@/lib/db";

/**
 * Which review sources the AI features may read (SourceRule.aiProcessingAllowed = false means
 * "never send this source's reviews to a model"). The rules table is tiny and changes only when
 * an operator edits it in /admin, so it is read once per ten minutes per server instance and
 * the check is then a set lookup, instead of a database query on every AI request. A provider
 * with no rule yet is allowed, same as the column default.
 */

const TTL_MS = 10 * 60 * 1000;
let cached: { at: number; blocked: Set<string> } | null = null;

export async function aiBlockedProviders(): Promise<Set<string>> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.blocked;
  const rules = await prisma.sourceRule.findMany({ select: { provider: true, aiProcessingAllowed: true } });
  cached = { at: Date.now(), blocked: new Set(rules.filter((r) => !r.aiProcessingAllowed).map((r) => r.provider)) };
  return cached.blocked;
}

export function resetAiPolicyCache(): void {
  cached = null;
}
