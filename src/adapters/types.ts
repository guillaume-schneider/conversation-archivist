import type {
  ArchivedArtifact,
  ArchivedAttachment,
  AttachmentOptions,
  ArchivedMessage,
  ArchivedSource,
  ConversationArchive,
  ConversationMetadata,
  ExtractionDiagnostics,
  Provider
} from "../shared/schema";

export interface PreparationResult {
  reason?: string;
  completed: boolean;
  warnings: string[];
  messages?: ArchivedMessage[];
}

export interface CaptureControl {
  signal: AbortSignal;
  progress(count: number): void;
  /**
   * Given the ids of the messages captured so far, true once the sweep has reached history
   * that is already archived: a library update then stops scrolling toward older turns.
   */
  reached?(messageIds: string[]): boolean;
}

export interface ConversationAdapter {
  provider: Provider;
  canHandle(location: Location, document: Document): boolean;
  preparePage(mode: "fast" | "complete", control: CaptureControl): Promise<PreparationResult>;
  extractConversationMetadata(): Promise<ConversationMetadata>;
  extractMessages(): Promise<ArchivedMessage[]>;
  extractSources(messages: ArchivedMessage[]): Promise<ArchivedSource[]>;
  extractAttachments(messages: ArchivedMessage[], options: AttachmentOptions): Promise<ArchivedAttachment[]>;
  extractArtifacts(messages: ArchivedMessage[]): Promise<ArchivedArtifact[]>;
  validateExtraction(archive: ConversationArchive): Promise<ExtractionDiagnostics>;
}

export interface AdapterSelectors {
  messageContainers: string[];
  assistantHints: string[];
  userHints: string[];
  contentContainers: string[];
  sourceCandidates: string[];
  attachmentCandidates: string[];
  artifactCandidates: string[];
}
