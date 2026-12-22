import { realpathSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

// Same layout as vitest.config.mts: node_modules links to the host's app/node_modules.
const host = (name: string) => realpathSync(path.resolve("node_modules/@getpaseo", name, "src"));
const modules = realpathSync(path.resolve("node_modules"));
const sdk = host("plugin");

export default defineConfig({
  root: path.resolve("."),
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
      "@getpaseo/highlight",
      "i18next",
      "@codemirror/language",
      "@lezer/highlight",
      "@lezer/common",
      "@lezer/lr",
    ],
  },
  resolve: {
    alias: [
      { find: "@amble/plugin/client/host", replacement: path.join(sdk, "client/host.ts") },
      { find: "@amble/plugin/client", replacement: path.join(sdk, "client/index.ts") },
      { find: /^@amble\/plugin$/, replacement: path.join(sdk, "index.ts") },
      { find: "react-native", replacement: path.join(modules, "react-native-web/dist/index.js") },
      { find: /^@amble-host\/app\//, replacement: `${host("app")}/` },
      { find: "@", replacement: host("app") },
      { find: /^react$/, replacement: path.join(modules, "react") },
      { find: /^react-dom/, replacement: path.join(modules, "react-dom") },
    ],
  },
  test: {
    maxWorkers: 1,
    include: ["client/notebooks.browser.test.mts"],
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
