import { buildMessage } from "../extraction/message-extractor";
import type { ArchivedMessage, ExtractionMode } from "../shared/schema";
import { stableId, wait } from "../shared/utils";
import { BaseDomAdapter } from "./base-dom-adapter";
import { ThreadCapture, type ThreadMessage } from "./thread-capture";
import type { AdapterSelectors, CaptureControl, PreparationResult } from "./types";

const turns = "user-query, model-response";
const historyPanel = "infinite-scroller.chat-history, #chat-history, [data-test-id='chat-history-container']";

export class GeminiAdapter extends BaseDomAdapter {
  provider = "gemini" as const;
  selectors: AdapterSelectors = {
    messageContainers: [turns],
    userHints: [],
    assistantHints: [],
    contentContainers: [],
    sourceCandidates: ["sources-carousel-inline a[href], a[href][class*='citation'], a[href][aria-label*='source' i]"],
    attachmentCandidates: ["img[src], a[download], a[href$='.pdf' i]"],
    artifactCandidates: []
  };

  canHandle(location: Location): boolean {
    return location.hostname === "gemini.google.com";
  }

  async extractMessages(): Promise<ArchivedMessage[]> {
    const root = document.querySelector(historyPanel) ?? document;
    const capture = new ThreadCapture();
    capture.add(Array.from(root.querySelectorAll(turns), (element, index) => {
      const role = roleOf(element);
      return { element, role, key: stableId(role, index), imageSources: imageSources(element) };
    }));
    return geminiMessages(capture.messages());
  }

  async preparePage(mode: ExtractionMode, control: CaptureControl): Promise<PreparationResult> {
    if (mode === "fast") return { completed: true, warnings: [] };
    const history = document.querySelector(historyPanel);
    const root = history ?? document;
    const scroller = findScroller(root.querySelector(turns), history);
    if (!scroller) return { completed: false, warnings: ["FULL_HISTORY_UNCONFIRMED"], reason: "Aucun panneau d’historique détecté." };

    const url = location.href;
    const originalDistance = scroller.scrollHeight - scroller.scrollTop;
    const capture = new ThreadCapture();
    const nodeKeys = new WeakMap<Element, string>();
    let sequence = 0;
    function keyOf(element: Element): string {
      const role = roleOf(element);
      const turnId = element.closest(".conversation-container")?.id;
      if (turnId) return role + "-" + turnId;
      const id = element.getAttribute("data-message-id") || element.id ||
        element.querySelector("message-content[id]")?.id;
      if (id) return role + "-" + id;
      let key = nodeKeys.get(element);
      if (!key) {
        key = stableId(role, sequence++);
        nodeKeys.set(element, key);
      }
      return key;
    }
    function checkConversation(): void {
      if (location.href !== url || (history && !history.isConnected)) {
        throw new Error("La conversation a changé pendant l’export. Relancez-le sur le fil souhaité.");
      }
    }
    function snapshot(): void {
      checkConversation();
      capture.add(Array.from(root.querySelectorAll(turns), element => ({
        element, role: roleOf(element), key: keyOf(element), imageSources: imageSources(element)
      })));
      control.progress(capture.size);
    }

    const deadline = Date.now() + 240_000;
    let warning = "FULL_SCROLL_LIMIT_REACHED";
    try {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: "instant" });
      await wait(180);
      snapshot();
      while (Date.now() < deadline && !control.signal.aborted) {
        const before = scroller.scrollTop;
        const height = scroller.scrollHeight;
        const first = root.querySelector(turns);
        const firstKey = first && keyOf(first);
        const step = Math.max(1, Math.floor(scroller.clientHeight * 0.8));
        if (before <= 1 && height > scroller.clientHeight) {
          // A prepend can leave the viewport at zero. Cross the top again to trigger the next page.
          scroller.scrollTo({ top: Math.min(step, 48), behavior: "instant" });
          await wait(60);
        }
        scroller.scrollTo({ top: Math.max(0, before - step), behavior: "instant" });
        await wait(180);
        snapshot();
        if (scroller.scrollTop > 1 && scroller.scrollTop < before) continue;

        // Gemini may prepend a page asynchronously, even when the height stays constant.
        let changed = false;
        for (let poll = 0; poll < 32 && Date.now() < deadline && !control.signal.aborted; poll++) {
          checkConversation();
          const head = root.querySelector(turns);
          if ((head && keyOf(head)) !== firstKey || height !== scroller.scrollHeight || scroller.scrollTop > before + 1) {
            snapshot();
            changed = true;
            break;
          }
          await wait(250);
        }
        if (!changed) {
          if (Date.now() < deadline) warning = "FULL_HISTORY_UNCONFIRMED";
          break;
        }
      }
      snapshot();
      const reason = warning === "FULL_SCROLL_LIMIT_REACHED"
        ? "Limite de quatre minutes atteinte."
        : "Aucun échange plus ancien chargé après huit secondes d’attente.";
      return { completed: false, warnings: control.signal.aborted ? [] : [warning], reason, messages: geminiMessages(capture.messages()) };
    } finally {
      if (location.href === url && scroller.isConnected) {
        scroller.scrollTo({ top: scroller.scrollHeight - originalDistance, behavior: "instant" });
      }
    }
  }
}

function imageSources(element: Element): string[] {
  return Array.from(element.querySelectorAll("img"), image => {
    const src = image.currentSrc || image.getAttribute("src");
    const lazy = image.getAttribute("data-src") || image.getAttribute("data-original");
    if (lazy && (!src || src.startsWith("data:"))) return lazy;
    return src || image.srcset.split(",")[0]?.trim().split(/\s+/)[0] || "";
  });
}

function findScroller(message: Element | null, history: Element | null): Element | null {
  for (let node = message?.parentElement ?? history; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && /auto|scroll|overlay/.test(getComputedStyle(node).overflowY)) return node;
  }
  if (history && history.scrollHeight > history.clientHeight) return history;
  return document.scrollingElement ?? history;
}

function roleOf(element: Element): "user" | "assistant" {
  return element.matches("user-query") ? "user" : "assistant";
}

function geminiMessages(thread: ThreadMessage[]): ArchivedMessage[] {
  const messages: ArchivedMessage[] = [];
  for (const { element: wrapper, role, key } of thread) {
    const contents = Array.from(wrapper.querySelectorAll(role === "user" ? ".query-text" : "message-content"));
    if (!contents.length) {
      const fallback = wrapper.querySelector(role === "user" ? "user-query-content" : ".response-content");
      if (fallback) contents.push(fallback);
    }
    if (!contents.length && !wrapper.querySelector("img[src], a[download]")) continue;
    const message = buildMessage("gemini", { wrapper, contents, role, index: messages.length, id: key });
    if (message.text || message.html.trim() || wrapper.querySelector("img[src]")) messages.push(message);
  }
  return messages;
}
