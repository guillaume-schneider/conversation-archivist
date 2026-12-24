import type { Plugin } from "vite";

export type PluginContext = "library" | "content";
export type PluginContract = "source" | "engine" | "output" | "pack" | "ui";

export interface FoundPlugin {
  id: string;
  name: string;
  dir: string;
  provides: PluginContract[];
  entries: Partial<Record<PluginContext, string>>;
  manifest: Partial<Record<"permissions" | "host_permissions" | "optional_permissions" | "optional_host_permissions", string[]>>;
}

export interface PluginOptions {
  root?: string;
  env?: Record<string, string | undefined>;
  mode?: string;
  plugins?: string;
}

export const CONTEXTS: PluginContext[];
export const CONTRACTS: PluginContract[];
export function readPlugin(dir: string): FoundPlugin;
export function pluginDirs(options?: Pick<PluginOptions, "root" | "env">): string[];
export function discoverPlugins(dirs: string[]): FoundPlugin[];
export function selectPlugins(found: FoundPlugin[], spec: string | undefined): FoundPlugin[];
export function loadPlugins(options?: PluginOptions): FoundPlugin[];
export function pluginModuleCode(plugins: FoundPlugin[], context: PluginContext): string;
export function mergeManifest<T extends object>(base: T, plugins: FoundPlugin[]): T;
export function brinfolioPlugins(options?: Pick<PluginOptions, "root" | "plugins">): Plugin;
