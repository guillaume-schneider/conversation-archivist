import type { ConversationMemory } from "./memory";

/** The data's format: raise its major when it changes, with a step in data/migrate.ts. */
export const SCHEMA_VERSION = "2.0.0";

import type { EngineRef, TokenUsage } from "../engines/engine";

/** brinfolio: a conversation held here, with moteurs that have no site of their own (docs/moteurs.md, step 4). */
export type Provider = import("../shared/web-providers").Site | "claude-code" | "codex" | "brinfolio";
export type MessageRole = "user" | "assistant" | "system" | "tool" | "unknown";
export type ExportFormat = "json" | "markdown" | "html" | "zip";
export type ExtractionMode = "fast" | "complete";
export type DiagnosticStatus = "complete" | "partial" | "failed";

export interface ConversationMetadata {
  id?: string;
  title: string;
  /** Set once the user renamed the conversation: the site's own title, kept to go back to. */
  providerTitle?: string;
  url: string;
  createdAt?: string;
  updatedAt?: string;
  exportedAt: string;
  language?: string;
  /** Where an agent's session ran (Claude Code): its working folder's name, and its git branch. */
  project?: string;
  branch?: string;
  /** A conversation held here that goes on from an archived one, after this message of it (docs/moteurs.md, step 4). */
  continues?: { key: string; messageId?: string };
  /**
   * A conversation held here where sites answered too (docs/moteurs.md, step 8): for each such moteur,
   * its conversation on the site, and the last message of this one it has seen.
   */
  threads?: Record<string, SiteThread>;
}

/** A site's own conversation, behind a conversation held here: where it is, and how far it has read. */
export interface SiteThread {
  key?: string;
  url: string;
  /** The id of the last message it knows, in this conversation or in the one it goes on from. */
  seen: string;
}

/** How ChatGPT draws a laid out reply (a diagram, a simulator), read in its page (capture/chatgpt/dil-state.ts). */
export interface LayoutDescription {
  /** The model's source, kept as text: never run (render/chatgpt/widgets.ts reads it). */
  code: string;
  /** The values its sliders held, by key. */
  state: Record<string, number>;
  /** The sources behind each pill, in the order the source cites them. */
  cites: Array<Array<{ url: string; title: string; label: string; date?: string }>>;
}

/**
 * A message's data that is not in its markup: kept apart, as data, and given to the rendering.
 * `layouts`: the descriptions of ChatGPT's laid out replies, by their container's
 * data-dil-source-message-id.
 */
export interface PageData {
  layouts?: Record<string, LayoutDescription>;
}

export interface ArchivedMessage {
  id: string;
  sourceId?: string;
  parentId?: string;
  index: number;
  role: MessageRole;
  authorName?: string;
  createdAt?: string;
  model?: string;
  /** In a conversation held here: the moteur that wrote this reply, as it was named then. */
  engine?: EngineRef;
  /** Its tokens, as the API counted them (an answer of a moteur with a key). */
  usage?: TokenUsage;
  /** In a conversation held here, a site's reply: the power level it was set to. */
  power?: string;
  /**
   * In a conversation held here, a reply: the blocks the person joined to its question (the
   * « Contexte » tab of the moteur's window), by name and length, sent before the question.
   */
  context?: { label: string; chars: number }[];
  text: string;
  markdown: string;
  html: string;
  rawHtml?: string;
  /** How rawHtml was kept: "xhtml" (render/render.ts), rendered again whenever shown; none: an older capture, shown as stored. */
  markup?: "xhtml";
  /** The RENDER_VERSION html, text and markdown were made with: a cache of the rendering. */
  render?: number;
  /** What the page held beside its markup, read when captured: see PageData. */
  page?: PageData;
  /** The capture format it was taken with (see capture/capture-version.ts); none: the first. */
  capture?: number;
  sourceRefs: string[];
  attachmentRefs: string[];
  artifactRefs: string[];
  warnings: string[];
}

export interface ArchivedSource {
  id: string;
  messageId: string;
  citationIndex?: number;
  title?: string;
  url?: string;
  resolvedUrl?: string;
  domain?: string;
  publisher?: string;
  snippet?: string;
  citedText?: string;
  rawHtml?: string;
  extractionMethod: "anchor" | "popover" | "dialog" | "visible-text" | "fallback";
  warnings: string[];
}

export interface ArchivedAttachment {
  id: string;
  messageId?: string;
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
  originalUrl?: string;
  localPath?: string;
  status: "detected" | "downloaded" | "metadata-only" | "failed" | "unsupported";
  sha256?: string;
  warnings: string[];
}

export interface ArchivedArtifact {
  id: string;
  messageId?: string;
  title?: string;
  artifactType?: string;
  language?: string;
  text?: string;
  markdown?: string;
  html?: string;
  rawHtml?: string;
  localPath?: string;
  warnings: string[];
}

export interface DiagnosticWarning {
  code: string;
  messageId?: string;
  details: string;
}

export interface ExtractionDiagnostics {
  coverage?: ExportCoverage;
  status: DiagnosticStatus;
  provider: Provider;
  messageCount: number;
  sourceCount: number;
  attachmentCount: number;
  artifactCount: number;
  warnings: DiagnosticWarning[];
}

export interface ConversationArchive {
  schemaVersion: string;
  provider: Provider;
  conversation: ConversationMetadata;
  messages: ArchivedMessage[];
  sources: ArchivedSource[];
  attachments: ArchivedAttachment[];
  artifacts: ArchivedArtifact[];
  /** Site icons kept when captured, by their address (Google's favicon service): data URLs, one copy for all its messages. */
  icons?: Record<string, string>;
  diagnostics: ExtractionDiagnostics;
}

/** A message replaced in the live conversation: kept in the stored archive's JSON only. */
export interface MessageRevision {
  messageId: string;
  role: MessageRole;
  text: string;
  markdown: string;
  replacedAt: string;
  /** edited: same message, new content; superseded: dropped from the visible thread (branch). */
  reason: "edited" | "superseded";
}

/**
 * The passage a brin was taken from: its exact text, and a little of the text around it to
 * tell it apart when the same words come back in the message (see data/brins.ts).
 */
export interface BrinQuote {
  exact: string;
  prefix: string;
  suffix: string;
}

/**
 * A brin (« strand » in English): a passage the person kept from a message, with its source.
 * The unit of what Brinfolio gathers; a note and labels are optional, added when they serve.
 * A deleted brin stays as a tombstone (`deleted`, emptied) so that a sync does not bring it back.
 */
export interface Brin {
  id: string;
  /** The message it was taken from, in this archive. */
  messageId: string;
  quote: BrinQuote;
  /** An exact copy of the passage, structure kept (lists, tables, code): it outlives a change of the message. */
  markdown: string;
  /** Why it matters, in the person's words. */
  note?: string;
  /** Free labels, such as « contrainte » or « à revoir »: not the archive's tags. */
  labels?: string[];
  createdAt: string;
  updatedAt: string;
  deleted?: true;
}

/** A conversation kept in the extension's library and updated as the conversation goes on. */
export interface StoredArchive extends ConversationArchive {
  /** ChatGPT ids positively identified as belonging to another thread during a repair. */
  foreignMessageIds?: string[];
  /**
   * When a capture last swept it from its newest message to its very first, on a page the browser drew.
   * Without it, the archive may lack messages above or between those it holds (a fast capture,
   * a sweep that skipped turns, one in a window covered by others): an update
   * then reads the whole thread, not only down to the archived ones.
   */
  readFromStart?: string;
  key: string;
  createdAt: string;
  updatedAt: string;
  revisions: MessageRevision[];
  /** The archives-page folder it is filed in (see data/folders.ts); none: not filed. */
  folderId?: string;
  /** Tags the user gave it (see data/tags.ts), without « # ». */
  tags?: string[];
  /** Passages the person kept from it, tombstones included (see data/brins.ts). */
  brins?: Brin[];
  /** What Brinfolio knows of it, for the moteurs it is sent to (see data/memory.ts). */
  memory?: ConversationMemory;
}

export interface ArchiveSummary {
  key: string;
  provider: Provider;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  imageCount: number;
  fileCount: number;
  sizeBytes: number;
  folderId?: string;
  tags?: string[];
  /** Brins kept from it (deleted ones aside), and the labels they carry: lists without reading archives. */
  brinCount?: number;
  brinLabels?: string[];
  /** Moteurs that answered in this conversation (deduplicated by id), for list filtering without reading the full archive. */
  engines?: EngineRef[];
  /** The RENDER_VERSION its messages' cached rendering was checked against (render/derived.ts); none: not yet. */
  render?: number;
}

export interface LibraryUpdate {
  created: boolean;
  added: number;
  edited: number;
  superseded: number;
  /** Messages captured again because their archived version was outdated, text unchanged. */
  refreshed?: number;
  /** Messages an earlier update had wrongly superseded, met again on the site and put back. */
  restored?: number;
  /** Images and other files stored by this run (failures count both). */
  imagesSaved: number;
  filesSaved: number;
  filesFailed: number;
  summary: ArchiveSummary;
}

export interface ExportOptions {
  /** library: save into the extension's archives; inspect: capture without saving for integrity checks. */
  destination?: "download" | "library" | "inspect";
  includeFilesOffline?: boolean;
  capturePreviews?: boolean;
  mode: ExtractionMode;
  formats: ExportFormat[];
  includeImages: boolean;
  includeAttachments: boolean;
  includeSources: boolean;
  includeArtifacts: boolean;
}

export interface AnalyzeResult {
  job?: ExportJob;
  provider?: Provider;
  /** Identifies the conversation in the library; absent on pages without a conversation id. */
  conversationKey?: string;
  title?: string;
  messageCount: number;
  /** Archived conversation only: loaded messages its archive lacks or holds with another text. */
  unarchived?: number;
  warnings: DiagnosticWarning[];
}

export type AttachmentOptions = Pick<ExportOptions, "includeImages" | "includeAttachments">;

/** What the content script reports to the popup once the files are saved. */
export interface ExportResult {
  coverage: ExportCoverage;
  messageCount: number;
  fileNames: string[];
  warnings: DiagnosticWarning[];
  library?: LibraryUpdate;
  /** Returned when destination === "inspect": full non-destructive capture from the site. */
  captured?: ConversationArchive;
}

export interface ExportCoverage {
  first: string;
  last: string;
  reason: string;
}

export interface ExportJob {
  id: string;
  destination?: "download" | "library" | "inspect";
  phase: "collecting" | "stopping" | "saving" | "done" | "failed";
  count: number;
  result?: ExportResult;
  failure?: string;
}

export interface ExportedFile {
  name: string;
  mimeType: string;
  data: string | Uint8Array;
}
