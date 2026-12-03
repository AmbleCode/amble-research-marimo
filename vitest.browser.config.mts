import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
const app = fileURLToPath(new URL("../../", import.meta.url));
export default defineConfig({
  root: app,
  esbuild: { jsx: "automatic" },
  optimizeDeps: {
    include: [
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "react",
      "react-dom/client",
      "react-native",
      "use-sync-external-store/shim/with-selector",
      "zod",
      "@amble/highlight",
    ],
  },
  resolve: {
    alias: [
      {
        find: "@amble/plugin/client/host",
        replacement: path.join(app, "packages/plugin/src/client/host.ts"),
      },
      {
        find: "@amble/plugin/client",
        replacement: path.join(app, "packages/plugin/src/client/index.ts"),
      },
      { find: /^@amble\/plugin$/, replacement: path.join(app, "packages/plugin/src/index.ts") },
      {
        find: "react-native",
        replacement: path.join(app, "node_modules/react-native-web/dist/index.js"),
      },
      { find: "@", replacement: path.join(app, "packages/app/src") },
      { find: /^react$/, replacement: path.join(app, "node_modules/react") },
      { find: /^react-dom/, replacement: path.join(app, "node_modules/react-dom") },
    ],
  },
  test: {
    maxWorkers: 1,
    include: ["plugin-examples/research-marimo/client/notebooks.browser.test.mts"],
    browser: {
      enabled: true,
      provider: playwright({
        actionTimeout: 5000,
        // Leave room around Vitest's frame so full-panel captures stay at 1:1
        // CSS pixels, including the compact doubled-text fixture.
        contextOptions: { viewport: { width: 1280, height: 5000 }, deviceScaleFactor: 1 },
      }),
      headless: true,
      instances: [{ browser: "chromium" }],
    },
  },
});
