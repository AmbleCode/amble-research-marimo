import { realpathSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// The host ships its plugin SDK and client as workspace packages that are not built in a fresh
// checkout, so load their TypeScript source. node_modules is a link to the host's app/node_modules
// (see .github/workflows/test.yml).
const host = (name: string) => realpathSync(path.resolve("node_modules/@getpaseo", name, "src"));
const sdk = host("plugin");

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@amble\/plugin$/, replacement: path.join(sdk, "index.ts") },
      { find: /^@amble\/plugin\/(server|client)$/, replacement: `${sdk}/$1/index.ts` },
      { find: /^@amble\/client$/, replacement: path.join(host("client"), "index.ts") },
    ],
  },
  test: {
    include: ["server/**/*.test.ts", "shared/**/*.test.ts", "client/**/*.test.{ts,tsx}"],
    exclude: ["**/*.browser.test.*", "node_modules/**"],
    maxWorkers: 1,
    testTimeout: 60_000,
  },
});
