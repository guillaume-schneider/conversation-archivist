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

/**
 * In-memory registry of active Brinfolio plugins.
 *
 * Pure TypeScript with no build-time virtual imports, so core modules and unit tests can
 * inspect or populate it directly without needing the Vite plugin loader.
 */
export class PluginRegistry implements PluginRegistryApi {
  private readonly loaded = new Map<string, PluginMeta>();
  private readonly sources = new Map<string, SourcePlugin>();
  private readonly engines = new Map<string, EnginePlugin>();
  private readonly outputs = new Map<string, OutputPlugin>();
  private readonly packs = new Map<string, PackPlugin>();
  private readonly uis = new Map<string, UIPlugin>();

  registerLibraryPlugin(plugin: LibraryPlugin): void {
    if (this.loaded.has(plugin.id)) return;
    this.loaded.set(plugin.id, { id: plugin.id, name: plugin.name, provides: [...plugin.provides] });
    plugin.setup(this);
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

  listPlugins(): PluginMeta[] {
    return [...this.loaded.values()];
  }

  sourcePlugins(): SourcePlugin[] {
    return [...this.sources.values()];
  }

  enginePlugins(): EnginePlugin[] {
    return [...this.engines.values()];
  }

  outputPlugins(): OutputPlugin[] {
    return [...this.outputs.values()];
  }

  packPlugins(): PackPlugin[] {
    return [...this.packs.values()];
  }

  uiPlugins(): UIPlugin[] {
    return [...this.uis.values()];
  }

  enginePluginFor(kind: EngineKind): EnginePlugin | undefined {
    for (const plugin of this.engines.values()) {
      if (plugin.kind === kind) return plugin;
    }
    return undefined;
  }

  relayPlugin(): EnginePlugin | undefined {
    return this.enginePluginFor("relay");
  }

  /** Implicit engines contributed by all registered EnginePlugins. */
  implicitEngines(): Engine[] {
    const list: Engine[] = [];
    for (const plugin of this.engines.values()) {
      list.push(...plugin.implicitEngines());
    }
    return list;
  }

  /** New-conversation URLs contributed by registered EnginePlugins. */
  newConversationUrls(): Partial<Record<ArchiveSummary["provider"], string>> {
    const urls: Partial<Record<ArchiveSummary["provider"], string>> = {};
    for (const plugin of this.engines.values()) {
      if (plugin.newConversationUrls) Object.assign(urls, plugin.newConversationUrls);
    }
    return urls;
  }

  relayProviders(): Set<ArchiveSummary["provider"]> {
    return new Set(Object.keys(this.newConversationUrls()) as ArchiveSummary["provider"][]);
  }

  reset(): void {
    this.loaded.clear();
    this.sources.clear();
    this.engines.clear();
    this.outputs.clear();
    this.packs.clear();
    this.uis.clear();
  }
}

export const pluginRegistry = new PluginRegistry();
