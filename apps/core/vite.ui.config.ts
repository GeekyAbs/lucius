import { resolve } from "node:path";
import { defineConfig } from "vite-plus";

// The Custom UI panels and board: one HTML page and its bundle, uploaded as-is by forge deploy.
export default defineConfig({
  root: resolve(import.meta.dirname, "src/ui"),
  base: "./",
  legacy: { inconsistentCjsInterop: true },
  build: {
    outDir: resolve(import.meta.dirname, ".ui"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
  },
});
