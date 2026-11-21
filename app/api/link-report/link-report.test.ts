import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { POST } from "./route";

// Integration test on throwaway rows: every report written here uses a slug starting with
// "test-linkreport-", and afterAll deletes them.
const RUN = Date.now();
const slug = (n: string) => `test-linkreport-${n}-${RUN}`;

function post(body: unknown, ip: string) {
  return POST(new Request("http://localhost/api/link-report", { method: "POST", headers: { "x-forwarded-for": ip, "content-type": "application/json" }, body: JSON.stringify(body) }));
}
const stored = (s: string) => prisma.feedbackSubmission.count({ where: { whereYouResearched: "link-report", whatYouBought: s } });

afterAll(async () => {
  await prisma.feedbackSubmission.deleteMany({ where: { whatYouBought: { startsWith: "test-linkreport-" } } });
});

describe("link report", () => {
  it("stores one marked report for a valid product id", async () => {
    const response = await post({ slug: slug("a") }, `10.0.0.${RUN % 200}`);
    expect(response.status).toBe(200);
    expect(await stored(slug("a"))).toBe(1);
  });

  it("thanks but stores nothing for the same address reporting the same product again", async () => {
    const ip = `10.1.0.${RUN % 200}`;
    expect((await post({ slug: slug("b") }, ip)).status).toBe(200);
    const again = await post({ slug: slug("b") }, ip);
    expect(await again.json()).toMatchObject({ ok: true, duplicate: true });
    expect(await stored(slug("b"))).toBe(1);
  });

  it("rejects anything that is not a product id, without storing it", async () => {
    for (const bad of [undefined, 42, "", "Has Spaces", "../etc/passwd", "a".repeat(300)]) {
      const response = await post({ slug: bad }, `10.2.0.${RUN % 200}`);
      expect(response.status, String(bad)).toBe(400);
    }
    expect(await prisma.feedbackSubmission.count({ where: { whatYouBought: { in: ["Has Spaces", "../etc/passwd"] } } })).toBe(0);
  });

  it("limits how many reports one address can send in an hour", async () => {
    const ip = `10.3.0.${RUN % 200}`;
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await post({ slug: slug(`flood${i}`) }, ip)).status);
    expect(codes.filter((c) => c === 200)).toHaveLength(8);
    expect(codes.filter((c) => c === 429)).toHaveLength(2);
  });
});
