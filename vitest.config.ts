import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Los tests de base comparten la instancia local: correrlos en serie.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
