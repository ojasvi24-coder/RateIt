import type { NextConfig } from "next";
import { ALLOWED_IMAGE_HOSTS } from "./lib/imageHosts";

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    remotePatterns: ALLOWED_IMAGE_HOSTS,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
