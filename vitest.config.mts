import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    // Integration tests make many round trips to the hosted database; vitest's 5s default
    // is too tight once that database is not on the same machine.
    testTimeout: 30000,
    hookTimeout: 60000,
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
