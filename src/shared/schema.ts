export const SCHEMA_VERSION = "1.0.0";

export type Provider = "chatgpt" | "claude" | "gemini";
export type MessageRole = "user" | "assistant" | "system" | "tool" | "unknown";
export type ExportFormat = "json" | "markdown" | "html" | "zip";
export type ExtractionMode = "fast" | "complete";
export type DiagnosticStatus = "complete" | "partial" | "failed";

export interface ConversationMetadata {
  id?: string;
  title: string;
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

export interface ExportOptions {
  includeFilesOffline?: boolean;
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
  title?: string;
  messageCount: number;
  warnings: DiagnosticWarning[];
}

export type AttachmentOptions = Pick<ExportOptions, "includeImages" | "includeAttachments">;

/** What the content script reports to the popup once the files are saved. */
export interface ExportResult {
  coverage: ExportCoverage;
  messageCount: number;
  fileNames: string[];
  warnings: DiagnosticWarning[];
}

export interface ExportCoverage {
  first: string;
  last: string;
  reason: string;
}

export interface ExportJob {
  id: string;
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
