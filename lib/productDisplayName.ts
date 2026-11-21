/**
 * Real imported product titles are often long retailer marketing strings (a 15+ word
 * title mixing model, color, bundle contents and SEO keywords). This derives a short
 * display name from the title itself, never inventing words: it keeps the leading phrase
 * (brand and model, generally the most specific real part of the title) plus any
 * distinguishing modifiers the title already states (storage size, carrier, condition),
 * joined with middots, e.g. "Motorola Moto G7 Play · 32GB · AT&T Prepaid". The full title
 * is never discarded, only shortened for card display; the product detail page always
 * shows the complete source title.
 */

const CARRIER_PATTERN =
  /\b(AT&T|Verizon|T-Mobile|Sprint|Boost Mobile|Cricket|MetroPCS|Metro by T-Mobile|US Cellular|Straight Talk|Simple Mobile|Tracfone|Xfinity Mobile)\b/i;
const STORAGE_PATTERN = /\b(\d+\s?(?:GB|TB|MB))\b/i;
const CONDITION_PATTERN = /\b(Refurbished|Renewed|Unlocked|Prepaid|New|Used|Open Box)\b/i;
const LEADING_PHRASE_MAX_WORDS = 6;

function firstMatch(text: string, pattern: RegExp): string | null {
  const match = pattern.exec(text);
  return match ? match[1].trim() : null;
}

/** Cuts the title at the first natural boundary (comma, dash, pipe, parenthesis) within a
 * reasonable length, or at a word-count cap if no boundary appears early enough. Always a
 * real, contiguous prefix of the title, never reworded. */
function leadingPhrase(title: string): string {
  // The dash boundary requires surrounding whitespace (" - ") so a hyphenated model number
  // or compound word ("915-000224", "On-Ear", "In-Ear") is never mistaken for a separator.
  const boundaryMatch = /^(.{8,60}?)(?:,|\s+-\s+|\s*\||\s*\(|\s+with\s|\s+for\s|\s+w\/)/i.exec(title);
  if (boundaryMatch) return boundaryMatch[1].trim();
  const words = title.split(/\s+/);
  return words.slice(0, LEADING_PHRASE_MAX_WORDS).join(" ");
}

export function shortProductName(fullName: string): string {
  const trimmed = fullName.trim();
  const lead = leadingPhrase(trimmed);
  const rest = trimmed.slice(lead.length);

  const modifiers: string[] = [];
  const storage = firstMatch(rest, STORAGE_PATTERN) ?? (lead.match(STORAGE_PATTERN) ? null : firstMatch(trimmed, STORAGE_PATTERN));
  if (storage && !lead.toLowerCase().includes(storage.toLowerCase())) modifiers.push(storage);
  const condition = firstMatch(trimmed, CONDITION_PATTERN);
  if (condition && !lead.toLowerCase().includes(condition.toLowerCase())) modifiers.push(condition);
  const carrier = firstMatch(trimmed, CARRIER_PATTERN);
  if (carrier && !lead.toLowerCase().includes(carrier.toLowerCase())) modifiers.push(carrier);

  if (modifiers.length === 0) return lead;
  return `${lead} · ${modifiers.join(" · ")}`;
}

/**
 * The words for a plain Amazon search for a product: its short name, with the brand in front only
 * when the short name does not already start with it ("Aftershokz Aeropex Mini", not
 * "Aftershokz Aftershokz Aeropex Mini").
 */
export function amazonSearchTerm(brand: string, fullName: string): string {
  const short = shortProductName(fullName);
  const b = brand.trim();
  return b && !short.toLowerCase().startsWith(b.toLowerCase()) ? `${b} ${short}` : short;
}
