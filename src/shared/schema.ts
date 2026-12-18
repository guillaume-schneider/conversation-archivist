export const SCHEMA_VERSION = "1.0.0";

export type Provider = "chatgpt" | "claude" | "gemini";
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
  text: string;
  markdown: string;
  html: string;
  rawHtml?: string;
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

/** A conversation kept in the extension's library and updated as the conversation goes on. */
export interface StoredArchive extends ConversationArchive {
  key: string;
  createdAt: string;
  updatedAt: string;
  revisions: MessageRevision[];
  /** The archives-page folder it is filed in (see library/folders.ts); none: not filed. */
  folderId?: string;
  /** Tags the user gave it (see library/tags.ts), without « # ». */
  tags?: string[];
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
}

export interface LibraryUpdate {
  created: boolean;
  added: number;
  edited: number;
  superseded: number;
  /** Images and other files stored by this run (failures count both). */
  imagesSaved: number;
  filesSaved: number;
  filesFailed: number;
  summary: ArchiveSummary;
}

export interface ExportOptions {
  /** library: save into the extension's archives instead of downloading files. */
  destination?: "download" | "library";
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
}

export interface ExportCoverage {
  first: string;
  last: string;
  reason: string;
}

export interface ExportJob {
  id: string;
  destination?: "download" | "library";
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
