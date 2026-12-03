import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
const app = (file: string) => fileURLToPath(new URL(`../../${file}`, import.meta.url));
export default defineConfig({
  root: app(""),
  resolve: {
    alias: [
      { find: /^@amble\/plugin$/, replacement: app("packages/plugin/src/index.ts") },
      { find: "@amble/plugin/server", replacement: app("packages/plugin/src/server/index.ts") },
      { find: /^@amble\/client$/, replacement: app("packages/client/src/index.ts") },
    ],
  },
  test: { include: ["plugin-examples/research-marimo/server/*.test.ts"], maxWorkers: 1 },
});
