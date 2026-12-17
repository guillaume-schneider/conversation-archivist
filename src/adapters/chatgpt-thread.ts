/**
 * ChatGPT thread markup as served since late September / October 2026. No element carries
 * data-message-author-role, data-message-id, conversation-turn-* or .markdown any more:
 *
 *   div[data-app-action-timeline-scroll]                 the thread's own scroller
 *     div[data-turn-key=<id>]                            one EXCHANGE (user + reply)
 *       div[data-chatgpt-search-unit-key="<k>:0:user"
 *           data-chatgpt-search-message-ids="<id>"]      the user message
 *         [data-user-message-bubble] … .whitespace-pre-wrap
 *       span[data-chatgpt-agent-turn-start]              opens every reply block
 *       div[data-chatgpt-search-unit-key="<k>:2:assistant"
 *           data-chatgpt-search-message-ids="<id> <id>"] the assistant message
 *         [data-markdown-text-style="assistant-message"] its text roots
 *
 * Agent-style replies (tool activity interleaved with text) render no search unit at all:
 * the block holding the reply marker is then the message. Activity lines ("Worked for…",
 * "Inspected…") carry text roots of their own and are skipped.
 *
 * The timeline is virtualized: turns scrolled far enough away are unmounted, so a complete
 * export snapshots messages while sweeping the scroller (see ThreadCapture).
 */
import type { MessageRole } from "../shared/schema";
import { textOf } from "../shared/utils";
import type { PreparationResult } from "./types";

const UNIT = "[data-chatgpt-search-unit-key], [data-content-search-unit-key]";
const REPLY_MARKER = "[data-chatgpt-agent-turn-start]";
const TEXT_ROOT = "[data-markdown-text-style]";
const ACTIVITY_LINE = "[class*='activity-header']";
const TURN = "[data-turn-key]";
const TIMELINE_SCROLLER = "[data-app-action-timeline-scroll]";
const UNIT_ROLE = /:(user|assistant|system|tool)$/i;

export interface ThreadMessage {
  element: Element;
  /** Stable across scroll positions, so snapshots of one message can be merged. */
  key: string;
  role: MessageRole;
}

/** Messages of the 2026-10 thread markup currently in the DOM, oldest first. */
export function findThreadMessages(root: ParentNode = document): ThreadMessage[] {
  const units = outermost(Array.from(root.querySelectorAll(UNIT)).filter((element) => unitRole(element)));
  const replies = Array.from(root.querySelectorAll(REPLY_MARKER))
    .map((marker): Element | null => marker.parentElement)
    .filter((block): block is Element => block !== null && block.querySelector(UNIT) === null);
  return chronological([...new Set([...units, ...replies])]).flatMap((element, position) => {
    const role = unitRole(element) ?? "assistant";
    const key = messageKey(element, role, position);
    return textOf(element) || element.querySelector("img") ? [{ element, key, role }] : [];
  });
}

/** The elements holding a message's text. Works on detached snapshots too. */
export function threadMessageContents(element: Element, role: MessageRole): Element[] {
  if (role === "user") {
    const bubble = element.querySelector("[data-user-message-bubble]");
    const text = bubble?.querySelector(".whitespace-pre-wrap") ?? bubble;
    return text ? [text] : [];
  }
  return outermost(Array.from(element.querySelectorAll(TEXT_ROOT))).filter((root) => {
    const activity = root.closest(ACTIVITY_LINE);
    return !activity || !element.contains(activity);
  });
}

export function findTimelineScroller(): Element | null {
  const scroller = document.querySelector(TIMELINE_SCROLLER);
  return scroller && scroller.scrollHeight > scroller.clientHeight ? scroller : null;
}

/**
 * Accumulates snapshots of the thread taken at different scroll positions. Each message
 * is cloned when seen, since the page may unmount it later; a fuller copy replaces an
 * earlier one (content rendered late). Order is rebuilt from the overlap between
 * consecutive snapshots.
 */
export class ThreadCapture {
  private readonly entries = new Map<string, ThreadMessage & { length: number }>();
  private readonly order: string[] = [];

  add(snapshot: ThreadMessage[]): void {
    const firstKnown = snapshot.find((message) => this.entries.has(message.key));
    // A snapshot sharing nothing with what is known is older: the sweep runs newest to oldest.
    let cursor = firstKnown ? this.order.indexOf(firstKnown.key) : 0;
    for (const message of snapshot) {
      const known = this.entries.get(message.key);
      const length = textOf(message.element).length;
      if (!known || length > known.length) {
        this.entries.set(message.key, { ...message, element: message.element.cloneNode(true) as Element, length });
      }
      const position = this.order.indexOf(message.key);
      if (position >= 0) {
        cursor = position + 1;
      } else {
        this.order.splice(cursor, 0, message.key);
        cursor += 1;
      }
    }
  }

  messages(): ThreadMessage[] {
    return this.order.flatMap((key) => this.entries.get(key) ?? []);
  }
}

const STALL_LIMIT = 3;

/**
 * Scrolls the thread from its newest end to its oldest, calling capture() at each step.
 * Works whichever way the scroller is laid out: it is column-reverse (scrollTop 0 is the
 * newest end, older history at negative offsets), and scroll offsets clamp to their range.
 */
export async function sweepTimeline(scroller: Element, capture: () => void): Promise<PreparationResult> {
  const originalTop = scroller.scrollTop;
  const warnings: string[] = [];
  await scrollAndSettle(scroller, Number.MAX_SAFE_INTEGER, 100);
  capture();
  let stalled = 0;
  for (let steps = 0; stalled < STALL_LIMIT; steps += 1) {
    if (steps === 400) {
      warnings.push("FULL_SCROLL_LIMIT_REACHED");
      break;
    }
    const before = scroller.scrollTop;
    // At the oldest end the offset stops moving: wait longer for lazily loaded history.
    await scrollAndSettle(scroller, before - stepTowardOldest(scroller), stalled > 0 ? 400 : 100);
    capture();
    stalled = Math.abs(scroller.scrollTop - before) < 1 ? stalled + 1 : 0;
  }
  scroller.scrollTo({ top: originalTop, behavior: "instant" });
  return { completed: warnings.length === 0, warnings };
}

/**
 * How far to scroll toward older history: bring the oldest turn currently mounted down to
 * three quarters of the view. It stays mounted, so the next snapshot overlaps this one
 * (which is how ThreadCapture orders them), and everything already mounted is skipped:
 * when the page keeps the whole thread in the DOM, one step reaches the top.
 */
function stepTowardOldest(scroller: Element): number {
  const view = scroller.getBoundingClientRect();
  const minimum = Math.max(200, scroller.clientHeight * 0.5);
  const tops = Array.from(scroller.querySelectorAll(TURN)).flatMap((turn) => boxTop(turn) ?? []);
  if (tops.length === 0) return Math.max(minimum, scroller.clientHeight * 0.8);
  return Math.max(minimum, view.bottom - scroller.clientHeight / 4 - Math.min(...tops));
}

async function scrollAndSettle(scroller: Element, top: number, quietMs: number): Promise<void> {
  const settled = settle(scroller, quietMs, quietMs * 4);
  scroller.scrollTo({ top, behavior: "instant" });
  await settled;
}

/** Resolves once no node has been added or removed under root for quietMs (or after maxMs). */
function settle(root: Element, quietMs: number, maxMs: number): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      observer.disconnect();
      clearTimeout(quiet);
      clearTimeout(limit);
      resolve();
    };
    const observer = new MutationObserver(() => {
      clearTimeout(quiet);
      quiet = setTimeout(done, quietMs);
    });
    let quiet = setTimeout(done, quietMs);
    const limit = setTimeout(done, maxMs);
    observer.observe(root, { childList: true, subtree: true });
  });
}

function unitRole(element: Element): MessageRole | undefined {
  const key = element.getAttribute("data-chatgpt-search-unit-key") ?? element.getAttribute("data-content-search-unit-key");
  const role = key?.match(UNIT_ROLE)?.[1]?.toLowerCase();
  return role as MessageRole | undefined;
}

function messageKey(element: Element, role: MessageRole, position: number): string {
  const listed = element.getAttribute("data-chatgpt-search-message-ids")?.trim().split(/\s+/)[0];
  if (listed) return listed;
  const selected = element.querySelector("[data-chatgpt-selection-message-id]")?.getAttribute("data-chatgpt-selection-message-id");
  if (selected) return selected;
  const turn = element.closest(TURN);
  const turnKey = turn?.getAttribute("data-turn-key");
  if (turn && turnKey) {
    if (unitRole(element)) return `${turnKey}:${role}`;
    // Agent-style reply: no id anywhere. Number it among its exchange's reply blocks.
    const replies = Array.from(turn.querySelectorAll(REPLY_MARKER)).map((marker): Element | null => marker.parentElement);
    return `${turnKey}:reply-${replies.indexOf(element) + 1}`;
  }
  return `${role}-${position + 1}`;
}

function outermost(elements: Element[]): Element[] {
  const set = new Set(elements);
  return elements.filter((element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (set.has(parent)) return false;
    }
    return true;
  });
}

/**
 * Oldest first. The timeline is laid out in reverse, so document order is not trusted when
 * layout is available: exchanges are ordered by where they sit on screen (older above),
 * messages within one exchange by document order. Without layout, document order.
 */
function chronological(elements: Element[]): Element[] {
  const inDocument = elements.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const placed = inDocument.map((element, index) => ({ element, index, top: boxTop(element.closest(TURN) ?? element) }));
  if (placed.some((item) => item.top === undefined)) return inDocument;
  return placed.sort((a, b) => a.top! - b.top! || a.index - b.index).map((item) => item.element);
}

// Viewport top of an element's box; undefined when it has none (display: contents, not laid out).
function boxTop(element: Element): number | undefined {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0 ? rect.top : undefined;
}
