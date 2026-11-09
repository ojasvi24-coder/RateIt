import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
  },
  resolve: {
    alias: {
      // "server-only" throws outside Next's bundler; it is a no-op guard, safe to stub
      // for the Vitest integration tests which import server-side matching code directly.
      "server-only": path.resolve(import.meta.dirname, "./vitest.server-only-stub.ts"),
      "@": path.resolve(import.meta.dirname, "."),
    },
  },
});
