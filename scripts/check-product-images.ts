import "dotenv/config";
import { prisma } from "../lib/db";

/**
 * Network check for "working image": requests each product image URL and flags it as
 * broken when the host answers with a missing page, a non-image, or a tiny file (the 1x1
 * tracking-pixel style placeholders). A timeout or connection error is inconclusive: the
 * image is left as it was and counted separately, never flagged on a guess.
 *
 * Re-running clears the flag for any image that now works, so a repaired URL becomes
 * visible again after `npm run catalog:refresh` (or the next importer run).
 *
 *   npm run catalog:check-images                 (every image of non-fictional products)
 *   npm run catalog:check-images -- --limit 200 --concurrency 12
 *
 * This only reads image hosts the site already renders from (lib/imageHosts.ts); it does not
 * touch any marketplace page.
 */

const MIN_IMAGE_BYTES = 500;

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Verdict = { ok: true } | { ok: false; note: string } | { inconclusive: true; note: string };

async function checkUrl(url: string): Promise<Verdict> {
  for (const method of ["HEAD", "GET"] as const) {
    try {
      const res = await fetch(url, {
        method,
        headers: method === "GET" ? { Range: "bytes=0-1023" } : undefined,
        signal: AbortSignal.timeout(15000),
        redirect: "follow",
      });
      if (method === "HEAD" && (res.status === 405 || res.status === 403 || res.status === 501)) continue;
      if (res.status >= 500) return { inconclusive: true, note: `http ${res.status}` };
      if (res.status === 404 || res.status === 410 || res.status === 403) return { ok: false, note: `http ${res.status}` };
      if (!res.ok && res.status !== 206) return { ok: false, note: `http ${res.status}` };
      const type = res.headers.get("content-type") ?? "";
      if (!type.startsWith("image/")) return { ok: false, note: `content-type ${type || "none"}` };
      const rangeTotal = /\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1];
      const length = Number(rangeTotal ?? res.headers.get("content-length") ?? "NaN");
      if (Number.isFinite(length) && length < MIN_IMAGE_BYTES) return { ok: false, note: `tiny image (${length} bytes)` };
      return { ok: true };
    } catch (error) {
      if (method === "GET") {
        return { inconclusive: true, note: error instanceof Error ? error.message : "network error" };
      }
    }
  }
  return { inconclusive: true, note: "no usable response" };
}

async function main(): Promise<void> {
  const limit = flag("limit") ? Number(flag("limit")) : undefined;
  const concurrency = flag("concurrency") ? Number(flag("concurrency")) : 12;

  const images = await prisma.productImage.findMany({
    where: { kind: { not: "placeholder" }, product: { dataOrigin: { not: "fictional_seed" } } },
    select: { id: true, url: true, broken: true, checkNote: true },
    orderBy: { id: "asc" },
    take: limit,
  });

  let working = 0;
  let newlyBroken = 0;
  let recovered = 0;
  let stillBroken = 0;
  let inconclusive = 0;
  let next = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = next++;
      if (index >= images.length) return;
      const image = images[index];
      // Placeholder-looking URLs are flagged by refreshProductEligibility; do not clear them.
      if (image.broken && image.checkNote === "placeholder url") {
        stillBroken++;
        continue;
      }
      const verdict = await checkUrl(image.url);
      if ("inconclusive" in verdict) {
        inconclusive++;
        continue;
      }
      if (verdict.ok) {
        working++;
        if (image.broken) {
          recovered++;
          await prisma.productImage.update({
            where: { id: image.id },
            data: { broken: false, checkedAt: new Date(), checkNote: null },
          });
        } else {
          await prisma.productImage.update({ where: { id: image.id }, data: { checkedAt: new Date() } });
        }
      } else {
        if (image.broken) stillBroken++;
        else newlyBroken++;
        await prisma.productImage.update({
          where: { id: image.id },
          data: { broken: true, checkedAt: new Date(), checkNote: verdict.note },
        });
      }
      if ((index + 1) % 200 === 0) console.error(`  checked ${index + 1}/${images.length}`);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  console.log(
    JSON.stringify(
      { checked: images.length, working, newlyBroken, stillBroken, recovered, inconclusive },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
