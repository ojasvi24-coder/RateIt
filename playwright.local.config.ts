import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Same as playwright.config.ts, but against a server already running on :4321 and the Chrome
// installed on this machine, so no browser download and no `prisma migrate deploy` is needed.
export default defineConfig({
  ...base,
  webServer: undefined,
  projects: base.projects?.map((p) => ({ ...p, use: { ...p.use, channel: "chrome" } })),
});
