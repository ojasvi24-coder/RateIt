import headphonesConfig from "@/data/categories/headphones.json";
import runningShoesConfig from "@/data/categories/running-shoes.json";
import electronicsConfig from "@/data/categories/electronics.json";
import homeKitchenConfig from "@/data/categories/home-kitchen.json";
import beautyPersonalCareConfig from "@/data/categories/beauty-personal-care.json";
import clothingAccessoriesConfig from "@/data/categories/clothing-accessories.json";
import sportsFitnessOutdoorConfig from "@/data/categories/sports-fitness-outdoor.json";
import gamingToysHobbiesConfig from "@/data/categories/gaming-toys-hobbies.json";
import toolsAutomotivePetConfig from "@/data/categories/tools-automotive-pet.json";
import type { CategoryConfig, CategoryId } from "@/lib/types";

/**
 * Pure, synchronous category config. Deliberately split out from lib/matching/index.ts
 * (which pulls in the Prisma client and is server-only) so client components can read
 * category config without bundling database code into the browser.
 *
 * Categories are data, not code: adding one means adding a JSON file here and importing
 * it below, not touching lib/matching's matching logic, which reads config generically.
 */
const ALL_CONFIGS: CategoryConfig[] = [
  headphonesConfig as CategoryConfig,
  runningShoesConfig as CategoryConfig,
  electronicsConfig as CategoryConfig,
  homeKitchenConfig as CategoryConfig,
  beautyPersonalCareConfig as CategoryConfig,
  clothingAccessoriesConfig as CategoryConfig,
  sportsFitnessOutdoorConfig as CategoryConfig,
  gamingToysHobbiesConfig as CategoryConfig,
  toolsAutomotivePetConfig as CategoryConfig,
];

const CATEGORY_CONFIGS: Record<CategoryId, CategoryConfig> = Object.fromEntries(
  ALL_CONFIGS.map((cfg) => [cfg.category, cfg]),
);

export function getCategoryConfig(categoryId: CategoryId): CategoryConfig {
  const config = CATEGORY_CONFIGS[categoryId];
  if (!config) throw new Error(`Unknown category: ${categoryId}`);
  return config;
}

export function getAllCategoryConfigs(): CategoryConfig[] {
  return ALL_CONFIGS;
}

export function isKnownCategory(categoryId: string): categoryId is CategoryId {
  return categoryId in CATEGORY_CONFIGS;
}
