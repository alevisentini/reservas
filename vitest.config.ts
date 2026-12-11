import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "server-only": fileURLToPath(new URL("./tests/unit/server-only-stub.ts", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Los tests de base comparten la instancia local: correrlos en serie.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
