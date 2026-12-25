import { buildDiagnostics } from "./diagnostics";
import { extractArtifactsFromMessages } from "./artifact-extractor";
import { extractAttachmentsFromMessages } from "./attachment-extractor";
import { extractMessagesFromDom } from "./message-extractor";
import { findMessageWrapper, registerMessageWrapper } from "./message-wrapper";
import { ThreadCapture, type ThreadMessage } from "./thread-capture";
import { extractMetadata } from "./metadata-extractor";
import { extractSourcesFromMessages } from "./source-extractor";
import type {
  ArchivedArtifact,
  ArchivedAttachment,
  AttachmentOptions,
  ArchivedMessage,
  ArchivedSource,
  ConversationArchive,
  ConversationMetadata,
  ExtractionDiagnostics,
  ExtractionMode,
  Provider
} from "../data/schema";
import { stableId, wait } from "../shared/utils";
import type { AdapterSelectors, CaptureControl, ConversationAdapter, PreparationResult } from "./types";

export abstract class BaseDomAdapter implements ConversationAdapter {
  abstract provider: Provider;
  abstract selectors: AdapterSelectors;
  abstract canHandle(location: Location, document: Document): boolean;

  async preparePage(mode: ExtractionMode, control: CaptureControl): Promise<PreparationResult> {
    if (mode === "fast") return { completed: true, warnings: [] };
    const originalX = scrollX;
    const originalY = scrollY;
    const warnings: string[] = [];
    const capture = new ThreadCapture();
    const messages = new Map<string, ArchivedMessage>();
    const nodeKeys = new WeakMap<Element, string>();
    const snapshot = async () => {
      const thread: ThreadMessage[] = [];
      for (const message of await this.extractMessages()) {
        const element = findMessageWrapper(message);
        if (!element) continue;
        const key = element.getAttribute("data-message-id") || nodeKeys.get(element) || `node-${messages.size}`;
        nodeKeys.set(element, key);
        const previous = messages.get(key);
        if (!previous || previous.text.length <= message.text.length) messages.set(key, message);
        thread.push({ element, key, role: message.role });
      }
      capture.add(thread);
      control.progress(capture.size);
      return control.reached?.([...messages.values()].map(message => message.id)) ?? false;
    };
    let previousHeight = -1;
    let joined = false;
    try {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
      await wait(180);
      joined = await snapshot();
      for (let i = 0; i < 18 && !joined && !control.signal.aborted; i += 1) {
        window.scrollTo({ top: 0, behavior: "instant" });
        await wait(120);
        // Jumping to the top skips the middle of the thread: only a join seen from the
        // newest end proves the capture is contiguous with the archive.
        await snapshot();
        const height = document.documentElement.scrollHeight;
        if (height === previousHeight || control.signal.aborted) break;
        previousHeight = height;
        window.scrollTo({ top: height, behavior: "instant" });
        await wait(180);
        if (i === 17) warnings.push("FULL_SCROLL_LIMIT_REACHED");
      }
    } finally {
      window.scrollTo({ left: originalX, top: originalY, behavior: "instant" });
    }
    const ordered = capture.messages().map(({ key, element }, index) => {
      const message = messages.get(key)!;
      message.index = index;
      if (!element.hasAttribute("data-message-id")) message.id = `${this.provider}-${stableId(message.role, index)}`;
      registerMessageWrapper(message, element);
      return message;
    });
    const reason = joined ? "Raccordé aux messages déjà archivés." : warnings.length
      ? "Limite de 18 parcours atteinte." : "La hauteur de la conversation est restée stable.";
    // A height that holds still once scrolled to the top: the whole thread is in the page.
    const startReached = !joined && !warnings.length && !control.signal.aborted;
    return { completed: warnings.length === 0, ...(startReached ? { startReached } : {}), warnings, messages: ordered, reason };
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

  async extractAttachments(messages: ArchivedMessage[], options: AttachmentOptions): Promise<ArchivedAttachment[]> {
    return extractAttachmentsFromMessages(messages, this.selectors, options);
  }

  async extractArtifacts(messages: ArchivedMessage[]): Promise<ArchivedArtifact[]> {
    return extractArtifactsFromMessages(messages, this.selectors);
  }

  async validateExtraction(archive: ConversationArchive): Promise<ExtractionDiagnostics> {
    return buildDiagnostics(this.provider, archive);
  }
}
