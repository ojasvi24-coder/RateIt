import { notFound } from "next/navigation";
import { loadProductPageData } from "@/lib/products/pageData";
import { getAuthorKey } from "@/lib/community/identity";
import type { PriorityKey } from "@/lib/types";
import { ProductDetail } from "@/components/product/ProductDetail";
import { ProductWindow } from "@/components/product/ProductWindow";
import { shortProductName } from "@/lib/productDisplayName";

/**
 * /products/[id] opened from inside the site (for example a result card): the same content as the
 * product page, in a window over the current page. A direct visit or reload renders
 * app/products/[id]/page.tsx instead.
 */
export default async function ProductWindowRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ p?: string }>;
}) {
  const { id } = await params;
  const { p } = await searchParams;
  const requested = p?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const data = await loadProductPageData(id, requested as PriorityKey[], await getAuthorKey());
  if (!data) notFound();

  const chosen = data.priorities
    .map((key) => data.config.priorities.find((d) => d.key === key)?.label)
    .filter(Boolean)
    .join(", ")
    .toLowerCase();

  return (
    <ProductWindow title={shortProductName(data.product.name)} topLabel={`${data.config.label} · verdict for ${chosen}`}>
      <ProductDetail data={data} headingLevel="h2" />
    </ProductWindow>
  );
}
