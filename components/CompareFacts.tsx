import Link from "next/link";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { shortProductName } from "@/lib/productDisplayName";
import { ProductPhoto } from "@/components/ProductPhoto";
import type { AggregateRating, Product } from "@/lib/types";

interface Row {
  label: string;
  values: string[];
}

function priceCell(product: Product): string {
  const label = priceDisplayLabel(product);
  return label ? `${formatPrice(product)} (${label})` : formatPrice(product);
}

function retailerCell(product: Product): string {
  if (product.retailerRatingAverage == null) return "Not stated";
  const count = product.retailerRatingCount != null ? ` from ${product.retailerRatingCount.toLocaleString("en-US")} ratings` : "";
  return `${product.retailerRatingAverage.toFixed(1)} out of 5${count} (${product.retailerRatingSource ?? "retailer"})`;
}

/** Rows come from catalog fields only: never from a generated summary. */
function buildRows(products: Product[], ratings: Record<string, AggregateRating | undefined>): Row[] {
  const rows: Row[] = [
    { label: "Price", values: products.map(priceCell) },
    { label: "Brand", values: products.map((p) => p.brand) },
    { label: "Retailer rating", values: products.map(retailerCell) },
    { label: "Reviews on file", values: products.map((p) => String(ratings[p.id]?.totalReviews ?? 0)) },
  ];
  const specKeys: string[] = [];
  for (const product of products) {
    for (const key of Object.keys(product.specs ?? {})) if (!specKeys.includes(key)) specKeys.push(key);
  }
  for (const key of specKeys.slice(0, 8)) {
    rows.push({ label: key, values: products.map((p) => p.specs?.[key] ?? "Not stated") });
  }
  return rows;
}

/**
 * The side-by-side facts for the products being compared: image, price (with the listed-
 * price label and source date), brand, retailer rating, and specs. Everything here is read
 * from catalog fields, so it renders whether or not any AI call works.
 */
export function CompareFacts({
  products,
  ratings,
  priorities,
}: {
  products: Product[];
  ratings: Record<string, AggregateRating | undefined>;
  priorities: string[];
}) {
  const rows = buildRows(products, ratings);
  return (
    <section aria-labelledby="compare-facts-heading" className="flex flex-col gap-3">
      <h2 id="compare-facts-heading" className="text-lg font-serif-heading">
        Side by side
      </h2>

      <div className="sm:hidden flex flex-col gap-4">
        {products.map((product, index) => (
          <div key={product.id} className="card p-4 flex flex-col gap-3" data-testid="compare-card">
            <div className="flex items-center gap-3">
              <ProductPhoto
                photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                category={product.category}
                name={product.name}
                className="w-14 h-14 shrink-0"
              />
              <Link href={`/products/${product.id}?p=${priorities.join(",")}`} className="underline font-medium" title={product.name}>
                {shortProductName(product.name)}
              </Link>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              {rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-[var(--color-text-muted)]">{row.label}</dt>
                  <dd className="text-[var(--color-text)]">{row.values[index]}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>

      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full border-collapse text-sm min-w-[480px]" data-testid="compare-facts-table">
          <thead>
            <tr>
              <th scope="col" className="text-left p-2 border-b-2 border-[var(--color-ink)]">
                <span className="sr-only">Fact</span>
              </th>
              {products.map((product) => (
                <th key={product.id} scope="col" className="text-left p-3 border-b-2 border-[var(--color-ink)] align-top">
                  <div className="flex items-center gap-2">
                    <ProductPhoto
                      photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                      category={product.category}
                      name={product.name}
                      className="w-14 h-14 shrink-0"
                    />
                    <Link href={`/products/${product.id}?p=${priorities.join(",")}`} className="underline" title={product.name}>
                      {shortProductName(product.name)}
                    </Link>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="text-left p-2 border-b border-[var(--color-border)] font-medium">
                  {row.label}
                </th>
                {row.values.map((value, i) => (
                  <td key={products[i].id} className="p-2 border-b border-[var(--color-border)] align-top">
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
