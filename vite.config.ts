import { build, defineConfig, type Plugin } from "vite";
import { resolve } from "node:path";

/**
 * Content scripts cannot import modules, so the content script is bundled on its own into a
 * single self-contained file. In the main build it would share chunks with the extension
 * pages (the exporters, the utilities) and import them.
 */
function contentScript(): Plugin {
  return {
    name: "archivist-content-script",
    apply: "build",
    async generateBundle() {
      const result = await build({
        configFile: false,
        logLevel: "silent",
        build: {
          write: false,
          rollupOptions: {
            input: resolve(__dirname, "src/content/content-script.ts"),
            output: { format: "iife", entryFileNames: "assets/content-script.js", inlineDynamicImports: true }
          }
        }
      });
      const [output] = Array.isArray(result) ? result : [result];
      const chunk = "output" in output ? output.output[0] : undefined;
      if (!chunk || chunk.type !== "chunk") throw new Error("Content script build produced no chunk");
      this.emitFile({ type: "asset", fileName: "assets/content-script.js", source: chunk.code });
    }
  };
}

export default defineConfig({
  plugins: [contentScript()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "src/popup/popup.html"),
        library: resolve(__dirname, "src/library/library.html"),
        offscreen: resolve(__dirname, "src/library/offscreen.html"),
        "service-worker": resolve(__dirname, "src/background/service-worker.ts")
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]"
      }
    }
  }
});
