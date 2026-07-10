import { buildDiagnostics } from "../diagnostics/diagnostics";
import { extractArtifactsFromMessages } from "../extraction/artifact-extractor";
import { extractAttachmentsFromMessages } from "../extraction/attachment-extractor";
import { extractMessagesFromDom } from "../extraction/message-extractor";
import { extractMetadata } from "../extraction/metadata-extractor";
import { extractSourcesFromMessages } from "../extraction/source-extractor";
import type {
  ArchivedArtifact,
  ArchivedAttachment,
  ArchivedMessage,
  ArchivedSource,
  ConversationArchive,
  ConversationMetadata,
  ExtractionDiagnostics,
  ExtractionMode,
  Provider
} from "../shared/schema";
import type { AdapterSelectors, ConversationAdapter, PreparationResult } from "./types";

export abstract class BaseDomAdapter implements ConversationAdapter {
  abstract provider: Provider;
  abstract selectors: AdapterSelectors;
  abstract canHandle(location: Location, document: Document): boolean;

  async preparePage(mode: ExtractionMode = "fast"): Promise<PreparationResult> {
    if (mode === "fast") return { completed: true, warnings: [] };
    const originalX = scrollX;
    const originalY = scrollY;
    const warnings: string[] = [];
    let previousHeight = -1;
    for (let i = 0; i < 18; i += 1) {
      window.scrollTo({ top: 0, behavior: "instant" });
      await wait(120);
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
      await wait(180);
      const height = document.documentElement.scrollHeight;
      if (height === previousHeight) break;
      previousHeight = height;
      if (i === 17) warnings.push("FULL_SCROLL_LIMIT_REACHED");
    }
    window.scrollTo({ left: originalX, top: originalY, behavior: "instant" });
    return { completed: warnings.length === 0, warnings };
  }

  async extractConversationMetadata(): Promise<ConversationMetadata> {
    return extractMetadata();
  }

  async extractMessages(): Promise<ArchivedMessage[]> {
    return extractMessagesFromDom(this.provider, this.selectors);
  }

  async extractSources(messages: ArchivedMessage[]): Promise<ArchivedSource[]> {
    return extractSourcesFromMessages(messages, this.selectors);
  }

  async extractAttachments(messages: ArchivedMessage[]): Promise<ArchivedAttachment[]> {
    return extractAttachmentsFromMessages(messages, this.selectors, true);
  }

  async extractArtifacts(messages: ArchivedMessage[]): Promise<ArchivedArtifact[]> {
    return extractArtifactsFromMessages(messages, this.selectors);
  }

  async validateExtraction(archive: ConversationArchive): Promise<ExtractionDiagnostics> {
    return buildDiagnostics(this.provider, archive);
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
