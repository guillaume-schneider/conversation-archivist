import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import { brinfolioPlugins } from "../../scripts/brinfolio-plugins.mjs";

const CACHE_DIR = resolve("node_modules/.cache/brinfolio-test-bundles");
const memory = new Map();
let srcStamp;

/** Lightweight fingerprint of src/ so cached bundles stay fresh after any edit. */
function sourceStamp() {
  if (srcStamp) return srcStamp;
  let maxMtime = 0;
  let count = 0;
  let totalSize = 0;
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const info = statSync(full);
        if (info.mtimeMs > maxMtime) maxMtime = info.mtimeMs;
        totalSize += info.size;
        count++;
      }
    }
  };
  walk(resolve("src"));
  try { walk(resolve("plugins")); } catch {}
  srcStamp = createHash("sha1").update(`${count}:${totalSize}:${Math.floor(maxMtime)}`).digest("hex").slice(0, 12);
  return srcStamp;
}

/**
 * Bundles a TypeScript entry once per source version and shares the result across
 * parallel `node --test` worker processes via a disk cache in `node_modules/.cache`.
 */
export async function bundleCode(entry, format = "iife", { plugins } = {}) {
  const input = entry.startsWith("src/") || entry.startsWith("plugins/") ? entry : "src/" + entry + ".ts";
  const key = `${input}:${format}:${plugins ?? "default"}`;
  if (memory.has(key)) return memory.get(key);

  const hash = createHash("sha1").update(`${key}:${sourceStamp()}`).digest("hex").slice(0, 16);
  const file = resolve(CACHE_DIR, `${hash}.js`);

  try {
    const cached = readFileSync(file, "utf8");
    memory.set(key, cached);
    return cached;
  } catch {}

  const result = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [brinfolioPlugins({ ...(plugins !== undefined ? { plugins } : {}) })],
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input,
        preserveEntrySignatures: "strict",
        output: { format, inlineDynamicImports: true }
      }
    }
  });
  const chunk = result.output.find(item => item.type === "chunk");
  if (!chunk) throw new Error("No chunk emitted for " + input);
  memory.set(key, chunk.code);

  try {
    mkdirSync(CACHE_DIR, { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    writeFileSync(tmp, chunk.code, "utf8");
    try {
      renameSync(tmp, file);
    } catch {
      try { unlinkSync(tmp); } catch {}
    }
  } catch {}

  return chunk.code;
}

/** Loads a TypeScript module as an ES module using the shared bundle cache. */
export async function loadModule(entry, options) {
  const code = await bundleCode(entry, "es", options);
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}
