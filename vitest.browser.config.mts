import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

// The host app workspace. node_modules is a link to its node_modules (see .github/workflows/test.yml),
// so its parent is the app. Host packages are loaded from TypeScript source, so nothing is built.
const modules = realpathSync(path.resolve("node_modules"));
const app = path.dirname(modules);
const hostSrc = (name: string) => path.join(app, "packages", name, "src");
const sdk = hostSrc("plugin");

export default defineConfig({
  root: path.resolve("."),
  // Keep the dependency cache out of the shared host node_modules.
  cacheDir: path.join(tmpdir(), "amble-research-marimo-vite"),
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
      "i18next",
      "@codemirror/language",
      "@lezer/highlight",
      "@lezer/common",
      "@lezer/lr",
      "@codemirror/legacy-modes/mode/clike",
      "@codemirror/legacy-modes/mode/cmake",
      "@codemirror/legacy-modes/mode/diff",
      "@codemirror/legacy-modes/mode/dockerfile",
      "@codemirror/legacy-modes/mode/groovy",
      "@codemirror/legacy-modes/mode/lua",
      "@codemirror/legacy-modes/mode/perl",
      "@codemirror/legacy-modes/mode/powershell",
      "@codemirror/legacy-modes/mode/properties",
      "@codemirror/legacy-modes/mode/protobuf",
      "@codemirror/legacy-modes/mode/r",
      "@codemirror/legacy-modes/mode/ruby",
      "@codemirror/legacy-modes/mode/shell",
      "@codemirror/legacy-modes/mode/sql",
      "@codemirror/legacy-modes/mode/stex",
      "@codemirror/legacy-modes/mode/swift",
      "@codemirror/legacy-modes/mode/toml",
      "@lezer/javascript",
      "@lezer/json",
      "@lezer/css",
      "@lezer/cpp",
      "@lezer/go",
      "@lezer/html",
      "@lezer/java",
      "@lezer/python",
      "@lezer/markdown",
      "@lezer/php",
      "@lezer/rust",
      "@lezer/xml",
      "@lezer/yaml",
      "lezer-elixir",
    ],
  },
  resolve: {
    alias: [
      { find: /^@amble\/plugin\/client\/host$/, replacement: path.join(sdk, "client/host.ts") },
      { find: /^@amble\/plugin\/client$/, replacement: path.join(sdk, "client/index.ts") },
      { find: /^@amble\/plugin$/, replacement: path.join(sdk, "index.ts") },
      { find: "react-native", replacement: path.join(modules, "react-native-web/dist/index.js") },
      // Host code the panel's theme imports, loaded from source.
      { find: /^@getpaseo\/highlight$/, replacement: path.join(hostSrc("highlight"), "index.ts") },
      { find: /^@amble-host\/app\//, replacement: `${hostSrc("app")}/` },
      { find: "@", replacement: hostSrc("app") },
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
