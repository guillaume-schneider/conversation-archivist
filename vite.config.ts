import { build, defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { brinfolioPlugins, loadPlugins, mergeManifest } from "./scripts/brinfolio-plugins.mjs";

/**
 * Content scripts cannot import modules, so the content script is bundled on its own into a
 * single self-contained file. In the main build it would share chunks with the extension
 * pages (the exporters, the utilities) and import them.
 */
function contentScript(): Plugin {
  let mode = "production";
  return {
    name: "archivist-content-script",
    apply: "build",
    configResolved(config) {
      mode = config.mode;
    },
    async generateBundle() {
      const plugins = loadPlugins({ mode });
      const activeIds = plugins.length ? plugins.map(plugin => plugin.id).join(",") : "none";
      // The content script, the one run in the page itself in the windows the extension opens,
      // and the one reading ChatGPT's widgets where the page keeps them.
      for (const entry of ["content-script", "page-visible", "chatgpt/dil-state"]) {
        const name = entry.split("/").pop()!;
        const result = await build({
          configFile: false,
          mode,
          logLevel: "silent",
          plugins: [brinfolioPlugins({ plugins: activeIds })],
          build: {
            write: false,
            rollupOptions: {
              input: resolve(__dirname, "src/capture/" + entry + ".ts"),
              output: { format: "iife", entryFileNames: "assets/" + name + ".js", inlineDynamicImports: true }
            }
          }
        });
        const [output] = Array.isArray(result) ? result : [result];
        const chunk = "output" in output ? output.output[0] : undefined;
        if (!chunk || chunk.type !== "chunk") throw new Error(name + " build produced no chunk");
        this.emitFile({ type: "asset", fileName: "assets/" + name + ".js", source: chunk.code });
      }
      const baseManifest = JSON.parse(readFileSync(resolve(__dirname, "manifest.json"), "utf8")) as Record<string, unknown>;
      const merged = mergeManifest(baseManifest, plugins);
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(merged, null, 2) + "\n" });
    }
  };
}

export default defineConfig({
  plugins: [brinfolioPlugins(), contentScript()],
  // The extension's Google client ID, when given at build time (otherwise the one in gdrive.ts).
  define: { __GOOGLE_CLIENT_ID__: JSON.stringify(process.env.GOOGLE_CLIENT_ID ?? "") },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "src/views/popup/popup.html"),
        library: resolve(__dirname, "src/views/library/library.html"),
        offscreen: resolve(__dirname, "src/sync/offscreen.html"),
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
