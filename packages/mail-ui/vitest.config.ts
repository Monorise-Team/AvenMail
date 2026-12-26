import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Całe ekrany rysują się wolno, gdy równolegle budują się inne paczki, a domyślny limit to 5 sekund.
    testTimeout: 20_000,
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
  },
});
