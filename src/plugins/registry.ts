import type { ArchiveSummary } from "../data/schema";
import type { Engine, EngineKind } from "../engines/engine";
import type {
  EnginePlugin,
  LibraryPlugin,
  OutputPlugin,
  PackPlugin,
  PluginMeta,
  PluginRegistryApi,
  SourcePlugin,
  UIPlugin
} from "./contracts";

export type PluginOrigin = "builtin" | "imported";

export interface RegisteredPluginInfo extends PluginMeta {
  enabled: boolean;
  origin: PluginOrigin;
  description?: string;
}

/**
 * In-memory registry of active Brinfolio plugins.
 *
 * Pure TypeScript with no build-time virtual imports, so core modules and unit tests can
 * inspect or populate it directly without needing the Vite plugin loader.
 */
export class PluginRegistry implements PluginRegistryApi {
  private readonly loaded = new Map<string, { meta: PluginMeta; origin: PluginOrigin; description?: string }>();
  private readonly disabled = new Set<string>();
  private readonly sources = new Map<string, SourcePlugin>();
  private readonly engines = new Map<string, EnginePlugin>();
  private readonly outputs = new Map<string, OutputPlugin>();
  private readonly packs = new Map<string, PackPlugin>();
  private readonly uis = new Map<string, UIPlugin>();

  registerLibraryPlugin(plugin: LibraryPlugin, origin: PluginOrigin = "builtin", description?: string): void {
    if (this.loaded.has(plugin.id)) return;
    this.loaded.set(plugin.id, {
      meta: { id: plugin.id, name: plugin.name, provides: [...plugin.provides] },
      origin,
      ...(description ? { description } : {})
    });
    plugin.setup(this);
  }

  unregisterPlugin(id: string): void {
    this.loaded.delete(id);
    this.sources.delete(id);
    this.engines.delete(id);
    this.outputs.delete(id);
    this.packs.delete(id);
    this.uis.delete(id);
    this.disabled.delete(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    if (enabled) this.disabled.delete(id);
    else this.disabled.add(id);
  }

  applyDisabled(ids: Iterable<string>): void {
    this.disabled.clear();
    for (const id of ids) this.disabled.add(id);
  }

  isEnabled(id: string): boolean {
    return !this.disabled.has(id);
  }

  registerSourcePlugin(plugin: SourcePlugin): void {
    this.sources.set(plugin.id, plugin);
  }

  registerEnginePlugin(plugin: EnginePlugin): void {
    this.engines.set(plugin.id, plugin);
  }

  registerOutputPlugin(plugin: OutputPlugin): void {
    this.outputs.set(plugin.id, plugin);
  }

  registerPackPlugin(plugin: PackPlugin): void {
    this.packs.set(plugin.id, plugin);
  }

  registerUIPlugin(plugin: UIPlugin): void {
    this.uis.set(plugin.id, plugin);
  }

  /** All registered plugins (including disabled ones), for settings UI. */
  listAllPlugins(): RegisteredPluginInfo[] {
    return [...this.loaded.values()].map(({ meta, origin, description }) => ({
      ...meta,
      enabled: this.isEnabled(meta.id),
      origin,
      ...(description ? { description } : {})
    }));
  }

  /** Active (enabled) plugins. */
  listPlugins(): PluginMeta[] {
    return [...this.loaded.values()]
      .filter(({ meta }) => this.isEnabled(meta.id))
      .map(({ meta }) => meta);
  }

  sourcePlugins(): SourcePlugin[] {
    return [...this.sources.values()].filter(plugin => this.isEnabled(plugin.id));
  }

  enginePlugins(): EnginePlugin[] {
    return [...this.engines.values()].filter(plugin => this.isEnabled(plugin.id));
  }

  outputPlugins(): OutputPlugin[] {
    return [...this.outputs.values()].filter(plugin => this.isEnabled(plugin.id));
  }

  packPlugins(): PackPlugin[] {
    return [...this.packs.values()].filter(plugin => this.isEnabled(plugin.id));
  }

  uiPlugins(): UIPlugin[] {
    return [...this.uis.values()].filter(plugin => this.isEnabled(plugin.id));
  }

  enginePluginFor(kind: EngineKind): EnginePlugin | undefined {
    for (const plugin of this.engines.values()) {
      if (plugin.kind === kind && this.isEnabled(plugin.id)) return plugin;
    }
    return undefined;
  }

  relayPlugin(): EnginePlugin | undefined {
    return this.enginePluginFor("relay");
  }

  /** Implicit engines contributed by all enabled EnginePlugins. */
  implicitEngines(): Engine[] {
    const list: Engine[] = [];
    for (const plugin of this.enginePlugins()) {
      list.push(...plugin.implicitEngines());
    }
    return list;
  }

  /** New-conversation URLs contributed by enabled EnginePlugins. */
  newConversationUrls(): Partial<Record<ArchiveSummary["provider"], string>> {
    const urls: Partial<Record<ArchiveSummary["provider"], string>> = {};
    for (const plugin of this.enginePlugins()) {
      if (plugin.newConversationUrls) Object.assign(urls, plugin.newConversationUrls);
    }
    return urls;
  }

  relayProviders(): Set<ArchiveSummary["provider"]> {
    return new Set(Object.keys(this.newConversationUrls()) as ArchiveSummary["provider"][]);
  }

  reset(): void {
    this.loaded.clear();
    this.disabled.clear();
    this.sources.clear();
    this.engines.clear();
    this.outputs.clear();
    this.packs.clear();
    this.uis.clear();
  }
}

export const pluginRegistry = new PluginRegistry();
