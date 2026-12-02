import { defaultClientConditions, defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

// The benchmark page is a plain single-page app; the conversion code runs in a module worker.
// "@techbypixel/source" makes the page, the worker and the tests use the package's TypeScript sources
// directly, so the package does not have to be built while working on the benchmark.
const SOURCE = "@techbypixel/source";

export default defineConfig({
  resolve: { conditions: [SOURCE, ...defaultClientConditions] },
  ssr: { resolve: { conditions: [SOURCE, ...defaultServerConditions], externalConditions: [SOURCE] } },
  worker: { format: "es" },
  server: { port: 3210, strictPort: true },
  test: { include: ["tests/**/*.test.ts"] },
});
