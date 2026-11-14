/**
 * Products that are accessories for a device, not the device itself (a silicone cover for an
 * AirPods case, an aux cable, a jack adapter, a charger). They were imported into the headphones
 * category because their listings and reviews mention headphones, but a shopper asking for the
 * best headphones for comfort should not be shown a case cover. Matched on the product name only,
 * and deliberately narrow: an earbud set that comes "with a charging case" is a real product and
 * is kept. Used by scripts/catalog-hide-accessories.ts, which hides (never deletes) the matches.
 */

const ACCESSORY_PATTERNS: RegExp[] = [
  // Covers and skins for a charging case.
  /\bcase cover\b/i,
  /\bcover for\b/i,
  /\bcase for (apple )?(air ?pods?|earbuds|headphones)\b/i,
  /\bsilicone (protective )?(skin|case|cover)\b/i,
  /\bprotective (case|cover|skin)\b/i,
  /\bcompatible with (apple )?air ?pods( pro| max)? case\b/i,
  // Cables, cords and adapters.
  /\b(aux|audio|extension|auxiliary) cable\b/i,
  /\bheadphone (cord|jack adapter)\b/i,
  /\b(lightning|usb[- ]?c) to 3\.5 ?mm\b/i,
  /\badapter\b/i,
  // Chargers sold on their own.
  /\bmagsafe charger\b/i,
  /\bwall charger\b/i,
  // Replaceable parts.
  /\breplacement (ear ?)?(tips?|pads?|cushions?)\b/i,
];

/** Words that mark an add-on (a bag, case, charger, cable) rather than the device itself. */
const ADD_ON_WORDS = /\b(bag|backpack|sleeve|case|cover|stand|charger|charging|cable|cord|skin|grip|mount|dock|holder|adapter|screen protector|cooling|mouse ?pads?)\b/i;

/**
 * Broader than looksLikeAccessory and for any category: true when the product's own name (the
 * part before "with", "includes" or the first comma or dash) is an add-on. "Earbuds with
 * Charging Case" is a real product and passes; "Controller Charging Dock" is an add-on.
 */
/**
 * The part of a listing's name that says what the product is: everything before "for", "with",
 * "compatible with", the first comma or a spaced dash. "Wireless Mouse, 2.4G, for Laptop" has the
 * head "Wireless Mouse", so it is not a laptop; "Acer Aspire 5 Slim Laptop, 15.6 inch" is.
 */
export function nameHead(productName: string): string {
  return productName.split(/\s+(?:for|with|includes?|compatible with|w\/)\s+|[,;(]|\s[-\u2013]\s/i)[0];
}

export function looksLikeAddOn(productName: string): boolean {
  const head = nameHead(productName);
  return ADD_ON_WORDS.test(head) || looksLikeAccessory(productName);
}

export function looksLikeAccessory(productName: string): boolean {
  return ACCESSORY_PATTERNS.some((pattern) => pattern.test(productName));
}
