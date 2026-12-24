/**
 * Brinfolio plugins at build time (docs/plugins.md).
 *
 * A plugin is a folder holding a `plugin.json` manifest and its entry points, one per context
 * it contributes to (the archives page, the sites' content script). The core (src/) never
 * imports a plugin: it reads the plugins chosen for this build through virtual modules,
 *
 *   virtual:brinfolio-plugins/library  →  default export: LibraryPlugin[]
 *   virtual:brinfolio-plugins/content  →  default export: ContentPlugin[]
 *
 * and registers them at start (src/plugins/library-host.ts, src/plugins/content-host.ts).
 *
 * Plugins are looked for in `plugins/` and in each folder listed in BRINFOLIO_PLUGIN_DIRS
 * (separated as PATH is), so that a private plugin can live outside this repository.
 * BRINFOLIO_PLUGINS chooses them: unset, all those found; « none » (or empty), none; otherwise
 * ids separated by commas. `vite build --mode public` builds with none, unless
 * BRINFOLIO_PLUGINS says otherwise.
 *
 * Plugins import the core as `@brinfolio/core/…`, the same wherever their folder lives.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CONTEXTS = ["library", "content"];
export const CONTRACTS = ["source", "engine", "output", "pack", "ui"];
const VIRTUAL = "virtual:brinfolio-plugins/";
const ID = /^[a-z][a-z0-9-]{1,40}$/;
const MANIFEST_KEYS = ["permissions", "host_permissions", "optional_permissions", "optional_host_permissions"];
const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const slash = path => path.replace(/\\/g, "/");

/** A plugin's manifest, checked: what is wrong in it stops the build, said with the file. */
export function readPlugin(dir) {
  const file = resolve(dir, "plugin.json");
  const fail = reason => {
    throw new Error("Brinfolio plugin " + slash(file) + ": " + reason);
  };
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    fail("unreadable (" + (error instanceof Error ? error.message : String(error)) + ")");
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) fail("not an object");
  if (typeof manifest.id !== "string" || !ID.test(manifest.id)) fail("its id must match " + ID);
  if (typeof manifest.name !== "string" || !manifest.name.trim()) fail("it needs a name");
  const provides = manifest.provides ?? [];
  if (!Array.isArray(provides) || provides.some(each => !CONTRACTS.includes(each))) fail("provides: one of " + CONTRACTS.join(", "));
  const entries = manifest.entries ?? {};
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) fail("entries must be an object");
  const resolved = {};
  for (const [context, entry] of Object.entries(entries)) {
    if (!CONTEXTS.includes(context)) fail("unknown context « " + context + " » (" + CONTEXTS.join(", ") + ")");
    if (typeof entry !== "string") fail("entry for " + context + " must be a path");
    const path = resolve(dir, entry);
    const inside = relative(dir, path);
    if (!inside || inside.startsWith("..") || isAbsolute(inside)) fail("entry for " + context + " leaves the plugin's folder");
    if (!existsSync(path)) fail("entry for " + context + " not found: " + entry);
    resolved[context] = path;
  }
  const extra = manifest.manifest ?? {};
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) fail("manifest must be an object");
  for (const key of Object.keys(extra)) {
    if (!MANIFEST_KEYS.includes(key)) fail("manifest." + key + " cannot be set by a plugin (" + MANIFEST_KEYS.join(", ") + ")");
    if (!Array.isArray(extra[key]) || extra[key].some(each => typeof each !== "string")) fail("manifest." + key + " must list strings");
  }
  return { id: manifest.id, name: manifest.name, dir, provides, entries: resolved, manifest: extra };
}

/** The folders plugins are looked for in: this repository's, then those BRINFOLIO_PLUGIN_DIRS adds. */
export function pluginDirs({ root = repository, env = process.env } = {}) {
  const extra = (env.BRINFOLIO_PLUGIN_DIRS ?? "").split(delimiter).map(each => each.trim()).filter(Boolean);
  return [resolve(root, "plugins"), ...extra.map(each => resolve(root, each))];
}

/** Every plugin found, by id; two plugins with one id stop the build. */
export function discoverPlugins(dirs) {
  const found = new Map();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      const folder = resolve(dir, name);
      if (!statSync(folder).isDirectory() || !existsSync(resolve(folder, "plugin.json"))) continue;
      const plugin = readPlugin(folder);
      const twin = found.get(plugin.id);
      if (twin) throw new Error("Brinfolio plugin « " + plugin.id + " » found twice: " + slash(twin.dir) + " and " + slash(folder));
      found.set(plugin.id, plugin);
    }
  }
  return [...found.values()];
}

/** The plugins a build takes: all, none, or those named (an unknown name stops the build). */
export function selectPlugins(found, spec) {
  if (spec === undefined || spec.trim() === "all") return found;
  const ids = spec.split(",").map(each => each.trim()).filter(Boolean);
  if (!ids.length || (ids.length === 1 && ids[0] === "none")) return [];
  const unknown = ids.filter(id => !found.some(plugin => plugin.id === id));
  if (unknown.length) {
    throw new Error("Unknown Brinfolio plugin(s): " + unknown.join(", ") + " (found: " + (found.map(each => each.id).join(", ") || "none") + ")");
  }
  return found.filter(plugin => ids.includes(plugin.id));
}

/** The plugins of this build, as the environment and the mode choose them. */
export function loadPlugins({ root = repository, env = process.env, mode, plugins } = {}) {
  const spec = plugins ?? env.BRINFOLIO_PLUGINS ?? (mode === "public" ? "none" : undefined);
  return selectPlugins(discoverPlugins(pluginDirs({ root, env })), spec);
}

/** The code of one context's virtual module: each plugin's entry for it, in order. */
export function pluginModuleCode(plugins, context) {
  const taking = plugins.filter(plugin => plugin.entries[context]);
  return [
    ...taking.map((plugin, index) => "import plugin" + index + " from " + JSON.stringify(slash(plugin.entries[context])) + ";"),
    "export default [" + taking.map((_, index) => "plugin" + index).join(", ") + "];",
    ""
  ].join("\n");
}

/** The extension's manifest with what the plugins ask for added, each permission once. */
export function mergeManifest(base, plugins) {
  const merged = structuredClone(base);
  for (const plugin of plugins) {
    for (const [key, values] of Object.entries(plugin.manifest)) {
      merged[key] = [...new Set([...(merged[key] ?? []), ...values])];
    }
  }
  return merged;
}

/**
 * The Vite plugin: resolves the virtual modules and `@brinfolio/core/…`. `plugins` overrides
 * BRINFOLIO_PLUGINS (tests use it).
 */
export function brinfolioPlugins({ root = repository, plugins } = {}) {
  let chosen;
  const core = slash(resolve(root, "src")) + "/";
  return {
    name: "brinfolio-plugins",
    enforce: "pre",
    config(_config, { mode }) {
      chosen = loadPlugins({ root, mode, plugins });
      return { resolve: { alias: [{ find: /^@brinfolio\/core\//, replacement: core }] } };
    },
    resolveId(id) {
      if (id.startsWith(VIRTUAL)) return "\0" + id;
      return undefined;
    },
    load(id) {
      if (!id.startsWith("\0" + VIRTUAL)) return undefined;
      const context = id.slice(VIRTUAL.length + 1);
      if (!CONTEXTS.includes(context)) throw new Error("Unknown plugin context: " + context);
      chosen ??= loadPlugins({ root, plugins });
      return pluginModuleCode(chosen, context);
    }
  };
}
