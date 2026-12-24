import type { ArchiveSummary } from "../../data/schema";
import type { Engine } from "../../engines/engine";
import type {
  RelayChoices,
  RelayModel,
  RelayOutcome,
  RelayProgress,
  RelaySessionHandle,
  RelayTarget
} from "../../plugins/contracts";
import { pluginRegistry } from "../../plugins/registry";

/**
 * Core facade for relay engine plugins (docs/plugins-et-architecture.md).
 *
 * The core never imports any web-relay implementation directly: it queries the plugin registry
 * for an active `EnginePlugin` of kind `"relay"`. When no relay plugin is installed (e.g. a
 * public build), `relayProviders.size === 0` and no relay UI is offered.
 */

export type { RelayChoices, RelayModel, RelayOutcome, RelayProgress, RelayTarget };
export type RelaySession = RelaySessionHandle;

export function hasRelayPlugin(): boolean {
  return pluginRegistry.relayPlugin() !== undefined;
}

export function canRelayAnswer(engine: Engine): boolean {
  return Boolean(pluginRegistry.relayPlugin()?.canAnswer(engine));
}

export function isRelaySession(session: unknown): session is RelaySessionHandle {
  return Boolean(session && typeof session === "object" && "archive" in session && (session as RelaySessionHandle).archive);
}

/** Providers where an active relay plugin can start a new conversation, mapped to their home URL. */
export const newConversationUrls: Partial<Record<ArchiveSummary["provider"], string>> = new Proxy(
  {} as Partial<Record<ArchiveSummary["provider"], string>>,
  {
    get(_target, prop) {
      if (typeof prop !== "string") return undefined;
      return pluginRegistry.newConversationUrls()[prop as ArchiveSummary["provider"]];
    },
    has(_target, prop) {
      return typeof prop === "string" && Object.hasOwn(pluginRegistry.newConversationUrls(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(pluginRegistry.newConversationUrls());
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop !== "string") return undefined;
      const urls = pluginRegistry.newConversationUrls();
      if (!Object.hasOwn(urls, prop)) return undefined;
      return { configurable: true, enumerable: true, value: urls[prop as ArchiveSummary["provider"]] };
    }
  }
);

/** Live view of providers currently backed by an active relay plugin. */
export const relayProviders = {
  has(provider: ArchiveSummary["provider"]): boolean {
    return pluginRegistry.relayProviders().has(provider);
  },
  get size(): number {
    return pluginRegistry.relayProviders().size;
  },
  [Symbol.iterator](): IterableIterator<ArchiveSummary["provider"]> {
    return pluginRegistry.relayProviders()[Symbol.iterator]();
  }
};

export function openRelaySession(target: RelayTarget): RelaySessionHandle {
  const plugin = pluginRegistry.relayPlugin();
  if (!plugin) throw new Error("Aucun plugin de relais web n’est actif.");
  return plugin.openSession(target);
}

export function freshRelaySession(provider: ArchiveSummary["provider"]): RelaySessionHandle {
  const plugin = pluginRegistry.relayPlugin();
  if (!plugin) throw new Error("Aucun plugin de relais web n’est actif.");
  return plugin.freshSession(provider);
}
