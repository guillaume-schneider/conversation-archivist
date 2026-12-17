import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "src/popup/popup.html"),
        "content-script": resolve(__dirname, "src/content/content-script.ts"),
        "service-worker": resolve(__dirname, "src/background/service-worker.ts")
      },
      output: {
        banner: chunk => chunk.name === "content-script" ? "(() => {" : "",
        footer: chunk => chunk.name === "content-script" ? "})();" : "",
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]"
      }
    }
  }
});
