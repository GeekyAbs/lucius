import { defineConfig } from "vite-plus";

// Forge manual packaging: one CommonJS file with every dependency inlined, shipped as-is by `forge deploy`.
export default defineConfig({
  pack: {
    entry: { index: "src/index.ts" },
    format: "cjs",
    platform: "node",
    target: "node24",
    outDir: "bundle",
    dts: false,
    deps: { onlyBundle: false },
  },
});
