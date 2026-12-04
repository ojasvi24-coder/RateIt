/** Line icon (24px grid) and soft glow for each category tile, from the 2026 design. */
export const CATEGORY_ART: Record<string, { icon: string; glow: string }> = {
  headphones: {
    icon: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z",
    glow: "radial-gradient(circle, #BBA4FF, rgba(187,164,255,0) 70%)",
  },
  electronics: {
    icon: "M5 6h14v9H5zM3 18h18",
    glow: "radial-gradient(circle, #95B2FF, rgba(149,178,255,0) 70%)",
  },
  home_kitchen: {
    icon: "M5 10h14v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM3 10h18M9 4v3M12 4v3M15 4v3",
    glow: "radial-gradient(circle, #FFD47B, rgba(255,212,123,0) 70%)",
  },
  beauty_personal_care: {
    icon: "M8 10h8v10H8zM10 6h4v4h-4zM12 6V3h4",
    glow: "radial-gradient(circle, #FFB17F, rgba(255,177,127,0) 70%)",
  },
  clothing_accessories: {
    icon: "M8 4L3 7l2 4 3-1v10h8V10l3 1 2-4-5-3a4 4 0 0 1-8 0z",
    glow: "radial-gradient(circle, #FF87C9, rgba(255,135,201,0) 70%)",
  },
  gaming_toys_hobbies: {
    icon: "M7 9h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.5 1.6L14 14h-4l-1.5 1.6A3 3 0 0 1 3 14v-1a4 4 0 0 1 4-4zM8 11v3M6.5 12.5h3M16 12h.01M18 13.5h.01",
    glow: "radial-gradient(circle, #A1DAFF, rgba(161,218,255,0) 70%)",
  },
  running_shoes: {
    icon: "M3 17h18v2H3zM3 17l1.5-7 4 1.5L11 8l3 4 5 1.5a2 2 0 0 1 2 2V17M8 13l1 1M11 12l1 1",
    glow: "radial-gradient(circle, #FF9682, rgba(255,150,130,0) 70%)",
  },
  sports_fitness_outdoor: {
    icon: "M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12",
    glow: "radial-gradient(circle, #D6FF71, rgba(214,255,113,0) 70%)",
  },
  tools_automotive_pet: {
    icon: "M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5a4 4 0 0 1-2-2zM5 5l3 3",
    glow: "radial-gradient(circle, #FFB47F, rgba(255,180,127,0) 70%)",
  },
};

export const FALLBACK_ART = {
  icon: "M12 3l2.5 6H21l-5 4 2 7-6-4-6 4 2-7-5-4h6.5z",
  glow: "radial-gradient(circle, #C9B4FF, rgba(201,180,255,0) 70%)",
};
