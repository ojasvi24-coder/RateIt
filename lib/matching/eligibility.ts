import type { Prisma } from "@/lib/generated/prisma/client";

/**
 * The single choke point for "is this product allowed on a customer-facing surface."
 * Real, verified-US-availability data only: never fictional/demo seed data, never a
 * product whose country could not be confirmed. Used by every read path that serves a
 * shopper (search, product pages, compare, the AI assistant) so eligibility can never
 * drift into an inconsistent, scattered set of ad hoc checks. See CLAUDE.md rule 3/4.
 */
export function customerFacingWhere(): Prisma.ProductWhereInput {
  return {
    status: "published",
    dataOrigin: { not: "fictional_seed" },
    availabilityCountry: "US",
  };
}

export function isCustomerFacingEligible(product: {
  status: string;
  dataOrigin: string;
  availabilityCountry: string | null;
}): boolean {
  return (
    product.status === "published" &&
    product.dataOrigin !== "fictional_seed" &&
    product.availabilityCountry === "US"
  );
}
