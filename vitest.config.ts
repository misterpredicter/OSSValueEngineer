import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    // Node is the default environment; component/DOM tests opt into jsdom with a
    // `// @vitest-environment jsdom` docblock at the top of the file.
    environment: "node",
    globals: true,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "tests/**/*.test.ts", "tests/**/*.test.tsx"],
    exclude: ["node_modules/**", ".next/**"],
    // The integration suites (tests/**) all share the single physical SQLite dev.db and
    // reset it in beforeEach. Running test files in parallel workers lets one file's reset
    // wipe rows another file is mid-flight relying on (flaky cross-file interference). Serialize
    // test-file execution so DB-backed suites never overlap. Pure unit files are cheap; the whole
    // suite still runs in ~1s. (Alternative — a per-worker DB — is heavier setup for no gain here.)
    fileParallelism: false,
  },
});
