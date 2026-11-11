import type { CategoryId } from "@/lib/types";

/**
 * Checked before everything else in CATEGORY_KEYWORDS below. A real imported title is often
 * "{primary device} ... {bundled accessory}" (for example "Ematic 7\" Portable DVD Player
 * with Matching Headphones and Bag", or a fitness tracker described as a "Sports Watch
 * Bracelet"), and a plain first-match keyword scan would classify it by whichever accessory
 * word it happens to contain (headphones, bracelet) rather than the actual product being
 * sold. Any of these anchor words forces "electronics" immediately, before the headphones
 * or clothing_accessories keyword lists below even run.
 */
const DEVICE_ANCHOR_KEYWORDS = [
  "tablet",
  "dvd player",
  "television",
  "monitor",
  "security sign",
  "surveillance",
  "router",
  "printer",
  "game console",
  "cctv",
  "activity tracker",
  "fitness tracker",
  "smartwatch",
  "smart watch",
  "pedometer",
];

/**
 * Product-type keyword classifier, for a source (Walmart's review export) that carries no
 * category/department column at all, only a free-text product title. This is deliberately
 * conservative: it only reclassifies a product away from its current category when a
 * keyword clearly belonging to another category appears in the title, and never guesses
 * when nothing matches, leaving the existing (fallback) category untouched. Order matters:
 * categories earlier in this list win on an ambiguous title (for example "wireless mouse"
 * matches electronics before it could be misread as a pet product).
 */
const CATEGORY_KEYWORDS: { category: CategoryId; keywords: string[] }[] = [
  {
    category: "headphones",
    keywords: ["headphone", "headphones", "earbud", "earbuds", "earphone", "earphones", "airpod", "ear bud"],
  },
  {
    category: "running_shoes",
    keywords: ["running shoe", "running shoes", "sneaker", "sneakers", "track shoe", "jogging shoe"],
  },
  {
    category: "beauty_personal_care",
    keywords: [
      "shampoo",
      "conditioner",
      "lotion",
      "makeup",
      "skincare",
      "skin care",
      "perfume",
      "cologne",
      "razor",
      "hair dryer",
      "toothbrush",
      "cosmetic",
      "moisturizer",
      "nail polish",
    ],
  },
  {
    category: "clothing_accessories",
    keywords: [
      "t-shirt",
      "tshirt",
      " shirt",
      "dress",
      "jacket",
      "jeans",
      "hoodie",
      "sweater",
      "scarf",
      "glove",
      "socks",
      "belt",
      "handbag",
      "wallet",
      "sunglasses",
      "necklace",
      "bracelet",
      "earring",
    ],
  },
  {
    category: "gaming_toys_hobbies",
    keywords: [
      "action figure",
      "board game",
      "card game",
      "puzzle",
      " lego",
      "doll",
      "rc car",
      "remote control car",
      "video game",
      "game controller",
      "building blocks",
      "stuffed animal",
      "plush toy",
    ],
  },
  {
    category: "sports_fitness_outdoor",
    keywords: [
      "tent",
      "sleeping bag",
      "yoga mat",
      "dumbbell",
      "bicycle",
      "treadmill",
      "fishing rod",
      "camping",
      "hiking",
      "exercise bike",
      "kayak",
      "backpack",
    ],
  },
  {
    category: "tools_automotive_pet",
    keywords: [
      "drill",
      "wrench",
      "screwdriver",
      "tire",
      "dog leash",
      "pet bed",
      "cat litter",
      "dog food",
      "cat food",
      "automotive",
      "car battery",
      "wiper blade",
      "tool set",
      "power tool",
    ],
  },
  {
    category: "home_kitchen",
    keywords: [
      "mixer",
      "blender",
      "toaster",
      "cookware",
      "frying pan",
      "cooking pot",
      "vacuum cleaner",
      "cutlery",
      "dinnerware",
      "bakeware",
      "coffee maker",
      "kettle",
      "microwave",
      "dishwasher",
      "slow cooker",
      "air fryer",
      "cutting board",
    ],
  },
  {
    category: "electronics",
    keywords: [
      "television",
      " tv ",
      "laptop",
      "computer",
      "monitor",
      "camera",
      "cctv",
      "surveillance",
      "speaker",
      "bluetooth",
      "smartphone",
      "tablet",
      "charger",
      "router",
      "modem",
      "printer",
      "dvd",
      "blu-ray",
      "radio",
      "drone",
      "hard drive",
      "webcam",
      "projector",
      "soundbar",
      "amplifier",
      "subwoofer",
      "headset",
      "microphone",
      "keyboard",
      "game console",
      "security sign",
    ],
  },
];

/**
 * Returns the best-matching category for a product title, or `fallback` when nothing in
 * the title matches another category's keywords. Never returns a category this module has
 * no keyword list for.
 */
export function classifyProductCategory(title: string, fallback: CategoryId): CategoryId {
  const lowerTitle = ` ${title.toLowerCase()} `;
  if (DEVICE_ANCHOR_KEYWORDS.some((keyword) => lowerTitle.includes(keyword))) {
    return "electronics";
  }
  for (const { category, keywords } of CATEGORY_KEYWORDS) {
    if (keywords.some((keyword) => lowerTitle.includes(keyword))) {
      return category;
    }
  }
  return fallback;
}
