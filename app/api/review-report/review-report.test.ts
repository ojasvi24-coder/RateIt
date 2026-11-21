import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { POST } from "./route";

// Integration test on throwaway rows: every report written here uses a review id starting with
// "testreviewreport", and afterAll deletes them.
const RUN = Date.now();
const id = (n: string) => `testreviewreport${n}${RUN}`.slice(0, 32);

function post(body: unknown, ip: string) {
  return POST(new Request("http://localhost/api/review-report", { method: "POST", headers: { "x-forwarded-for": ip, "content-type": "application/json" }, body: JSON.stringify(body) }));
}
const stored = (reviewId: string) => prisma.feedbackSubmission.count({ where: { whereYouResearched: "review-report", whatYouBought: reviewId } });

afterAll(async () => {
  await prisma.feedbackSubmission.deleteMany({ where: { whatYouBought: { startsWith: "testreviewreport" } } });
});

describe("review report", () => {
  it("stores one marked report with its reason", async () => {
    const response = await post({ reviewId: id("a"), reason: "spam" }, `10.20.0.${RUN % 200}`);
    expect(response.status).toBe(200);
    const row = await prisma.feedbackSubmission.findFirst({ where: { whatYouBought: id("a") } });
    expect(row).toMatchObject({ whereYouResearched: "review-report", whatWasConfusing: "spam" });
  });

  it("thanks but stores nothing for the same address reporting the same review again", async () => {
    const ip = `10.21.0.${RUN % 200}`;
    expect((await post({ reviewId: id("b"), reason: "abusive" }, ip)).status).toBe(200);
    expect(await (await post({ reviewId: id("b"), reason: "abusive" }, ip)).json()).toMatchObject({ ok: true, duplicate: true });
    expect(await stored(id("b"))).toBe(1);
  });

  it("rejects a bad review id or an unknown reason, storing nothing", async () => {
    const ip = `10.22.0.${RUN % 200}`;
    expect((await post({ reviewId: "Has Spaces", reason: "spam" }, ip)).status).toBe(400);
    expect((await post({ reviewId: id("c"), reason: "because" }, ip)).status).toBe(400);
    expect((await post({ reviewId: 7, reason: "spam" }, ip)).status).toBe(400);
    expect(await stored(id("c"))).toBe(0);
  });

  it("limits how many reports one address can send in an hour", async () => {
    const ip = `10.23.0.${RUN % 200}`;
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await post({ reviewId: id(`flood${i}`), reason: "other" }, ip)).status);
    expect(codes.filter((c) => c === 200)).toHaveLength(10);
    expect(codes.filter((c) => c === 429)).toHaveLength(2);
  });
});
