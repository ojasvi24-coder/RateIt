import { nameHead } from "@/lib/catalog/accessoryRules";

/**
 * Listings that are not something a shopper reviews as a product: digital gift cards and codes,
 * and editions sold for another country (a UK or German version of a game), which are not the
 * U.S. product the rest of the page describes. Matched on the listing's name only, and narrow on
 * purpose. Used by scripts/catalog-hide-nonproducts.ts, which hides (never deletes) the matches.
 */

const GIFT_OR_CODE = /\b(gift cards?|e-?gift|digital gift|store credit|prepaid card)\b/i;
const DIGITAL_CODE_TAG = /\[(digital|download|email delivery)[^\]]*\]/i;
const OTHER_COUNTRY_EDITION = /\((uk|eu|european|german|french|italian|spanish|japan(ese)?|asian|australian|import)[^)]*\)|\b(uk|eu|german|french|italian|spanish|japan(ese)?|european|australian) (version|edition)\b/i;

export function looksLikeNonProduct(productName: string): boolean {
  return GIFT_OR_CODE.test(nameHead(productName)) || DIGITAL_CODE_TAG.test(productName) || OTHER_COUNTRY_EDITION.test(productName);
}
