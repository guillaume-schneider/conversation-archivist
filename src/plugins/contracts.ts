import type { ArchivedMessage, ArchiveSummary, ConversationArchive, LibraryUpdate, Provider, StoredArchive } from "../data/schema";
import type { Engine, EngineKind } from "../engines/engine";
import type { MediaAttachment } from "../shared/media-attachments";
import type { ConnectionResult } from "../shared/provider-connection";
import type { Site } from "../shared/web-providers";

/**
 * Core plugin contracts for Brinfolio (docs/plugins-et-architecture.md).
 *
 * Plugins never reach into the core internals directly; they register against these typed
 * contracts through the plugin registry. The core (src/) never imports from plugins/.
 */

export type PluginContract = "source" | "engine" | "output" | "pack" | "ui";

export interface PluginMeta {
  id: string;
  name: string;
  provides: PluginContract[];
}

/** A model or power level offered by an engine session. */
export interface RelayModel {
  label: string;
  /** The line under the name, when the menu has one (e.g. Gemini puts the model's name there). */
  detail?: string;
  selected: boolean;
}

/** What an engine's menu offers: its models, and how hard they think when supported. */
export interface RelayChoices {
  defaultOnly?: boolean;
  current?: string;
  models: RelayModel[];
  power?: { current?: string; levels: RelayModel[] };
  /** When no menu listed models: each picker tried, and what its menu held. */
  seen?: string[];
}

export type RefreshOutcome =
  | { status: "updated"; update: LibraryUpdate }
  | { status: "failed"; reason: string }
  | { status: "stopped" };

export type CheckOutcome =
  | { status: "checked"; unarchived: number }
  | { status: "failed"; reason: string }
  | { status: "stopped" };

export type InspectOutcome =
  | { status: "captured"; archive: ConversationArchive }
  | { status: "failed"; reason: string }
  | { status: "stopped" };

/** Session handle exposed by a SourcePlugin to check, refresh or inspect archives from its source. */
export interface RefreshSessionHandle {
  stop(): void;
  check(summary: ArchiveSummary, progress: (text: string) => void): Promise<CheckOutcome>;
  refresh(summary: ArchiveSummary, progress: (text: string) => void): Promise<RefreshOutcome>;
  inspect(summary: ArchiveSummary, progress: (text: string) => void): Promise<InspectOutcome>;
  close(): Promise<void>;
}

export type RelayProgress =
  | { phase: "opening" | "sending" | "waiting" | "saving" }
  | { phase: "writing"; markdown: string; html: string };

export type RelayOutcome =
  | { status: "done"; markdown: string; messageId?: string; update: RefreshOutcome }
  | { status: "failed"; reason: string; markdown?: string }
  | { status: "stopped"; markdown?: string };

/** The conversation a relay session talks to: no key yet for a new one, until its first message. */
export interface RelayTarget {
  key?: string;
  url: string;
  provider: ArchiveSummary["provider"];
}

/** Live session handle exposed by an EnginePlugin (such as the web relay). */
export interface RelaySessionHandle {
  readonly archive: RelayTarget;
  readonly sending: boolean;
  checkConnection(): Promise<ConnectionResult>;
  reply(text: string, progress: (step: RelayProgress) => void, _history?: unknown, attachments?: MediaAttachment[]): Promise<RelayOutcome>;
  models(progress?: (step: RelayProgress) => void): Promise<RelayChoices>;
  choosePower(label: string, index: number): Promise<string | undefined>;
  chooseModel(label: string): Promise<string | undefined>;
  diagnose(progress?: (step: RelayProgress) => void): Promise<string>;
  show(): Promise<boolean>;
  stop(): void;
  close(): Promise<void>;
  end(): Promise<void>;
}

/** 1. SourcePlugin (IN): normalises an external source into an anchorable archive and optionally refreshes it. */
export interface SourcePlugin {
  id: string;
  name: string;
  ingest?(input: unknown): Promise<StoredArchive>;
  canRefresh?(summary: ArchiveSummary): boolean;
  openRefreshSession?(): RefreshSessionHandle;
}

/** 2. EnginePlugin: exposes models and live sessions for an engine kind. */
export interface EnginePlugin {
  id: string;
  name: string;
  kind: EngineKind;
  /** Implicit engines contributed without user setup (e.g. web site relays). */
  implicitEngines(): Engine[];
  /** Providers where a new conversation can be started, mapped to their home URL. */
  newConversationUrls?: Partial<Record<ArchiveSummary["provider"], string>>;
  canAnswer(engine: Engine): boolean;
  openSession(target: RelayTarget): RelaySessionHandle;
  freshSession(provider: ArchiveSummary["provider"]): RelaySessionHandle;
  checkConnection?(site: Site): Promise<ConnectionResult>;
}

/** 3. OutputPlugin (OUT): publishes a selected folio or set of fils to an external target. */
export interface OutputPlugin {
  id: string;
  name: string;
  publish(payload: unknown, options?: Record<string, unknown>): Promise<{ targetId: string; publishedAt: string }>;
}

/** 4. PackPlugin: declarative, zero-code profiles, prompts and folio templates. */
export interface PackPlugin {
  id: string;
  name: string;
  analystProfiles?: { id: string; name: string; prompt: string }[];
  folioTemplates?: { id: string; name: string; sections: string[] }[];
}

/** 5. UIPlugin: declarative CSS themes and actions (no arbitrary DOM script injection). */
export interface UIPlugin {
  id: string;
  name: string;
  themeCss?: string;
  actions?: { id: string; label: string; slot: "folio" | "reader" | "library"; run: () => void | Promise<void> }[];
}

export interface PluginRegistryApi {
  registerSourcePlugin(plugin: SourcePlugin): void;
  registerEnginePlugin(plugin: EnginePlugin): void;
  registerOutputPlugin(plugin: OutputPlugin): void;
  registerPackPlugin(plugin: PackPlugin): void;
  registerUIPlugin(plugin: UIPlugin): void;
}

/** Entry point exported by a plugin for the library (archives page) context. */
export interface LibraryPlugin extends PluginMeta {
  setup(registry: PluginRegistryApi): void;
}

/** Context passed to a content-script plugin when handling a runtime message. */
export interface ContentPluginContext {
  provider: Provider;
  extractMessages(): Promise<ArchivedMessage[]>;
  conversationKey(): string | undefined;
  isExportRunning(): boolean;
}

export interface ContentPluginMessage {
  type: string;
  [key: string]: unknown;
}

/** Entry point exported by a plugin for the browser content-script context. */
export interface ContentPlugin extends PluginMeta {
  handleMessage(message: ContentPluginMessage, context: ContentPluginContext): Promise<unknown> | undefined;
}
