import { resolve } from "node:path";
import { defineConfig } from "vite-plus";

const MODULE_SCRIPT = /<script[^>]*type="module"[^>]*><\/script>/g;

/** Forge wants the resource's script tags in the body; Vite injects them into the head. */
const scriptsInBody = {
  name: "forge-scripts-in-body",
  enforce: "post" as const,
  transformIndexHtml(html: string) {
    const scripts = html.match(MODULE_SCRIPT) ?? [];
    return html
      .replace(MODULE_SCRIPT, "")
      .replace("</body>", `  ${scripts.join("\n    ")}\n  </body>`);
  },
};

// The UI Kit resource is manually packaged (Forge CLI does not build it): Vite emits
// HTML + one ESM bundle with JSX already transformed, which forge deploy uploads as-is.
export default defineConfig({
  root: resolve(import.meta.dirname, "src/frontend"),
  base: "./",
  plugins: [scriptsInBody],
  // The default import of a CommonJS package is its `default`, not the whole module:
  // without this `ForgeReconciler.render` does not exist and the page stays blank.
  legacy: { inconsistentCjsInterop: true },
  build: {
    outDir: resolve(import.meta.dirname, ".admin"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: resolve(import.meta.dirname, "src/frontend/index.html"),
      output: { codeSplitting: false },
    },
  },
});
