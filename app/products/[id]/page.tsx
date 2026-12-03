import { notFound } from "next/navigation";
import { loadProductPageData } from "@/lib/products/pageData";
import { getAuthorKey } from "@/lib/community/identity";
import type { PriorityKey } from "@/lib/types";
import { ProductDetail } from "@/components/product/ProductDetail";
import { Glow, StarBlob } from "@/components/design/Glow";

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ p?: string }>;
}) {
  const { id } = await params;
  const { p } = await searchParams;

  // Priorities named in the link, if any; the loader falls back to the category's first three.
  const requested = p?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const data = await loadProductPageData(id, requested as PriorityKey[], await getAuthorKey());
  if (!data) notFound();

  return (
    <div className="relative overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1200px] overflow-hidden">
        <StarBlob name="violet-blue" className="-right-[220px] top-10 w-[700px] h-[700px]" style={{ transform: "rotate(10deg)", opacity: 0.35 }} />
        <Glow color="lemon" className="-left-40 top-10 w-[420px] h-[420px]" />
      </div>
      <div className="relative max-w-[940px] mx-auto px-4 sm:px-8 pt-4 pb-24">
        <div className="glass rounded-[32px] bg-[rgba(251,249,242,.8)] px-5 py-6 sm:px-8 sm:py-9">
          <ProductDetail data={data} />
        </div>
      </div>
    </div>
  );
}
