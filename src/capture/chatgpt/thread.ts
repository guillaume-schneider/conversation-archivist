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
import type { MessageRole } from "../../data/schema";
import { later } from "../../shared/clock";
import { textOf } from "../../shared/utils";
import type { ThreadMessage } from "../thread-capture";
import type { PreparationResult } from "../types";

const UNIT = "[data-chatgpt-search-unit-key], [data-content-search-unit-key]";
const REPLY_MARKER = "[data-chatgpt-agent-turn-start]";
const TEXT_ROOT = "[data-markdown-text-style]";
const ACTIVITY_LINE = "[class*='activity-header']";
const TURN = "[data-turn-key]";
const TIMELINE_SCROLLER = "[data-app-action-timeline-scroll]";
const UNIT_ROLE = /:(user|assistant|system|tool)$/i;

/** Messages of the 2026-10 thread markup currently in the DOM, oldest first. */
export function findThreadMessages(root: Element): ThreadMessage[] {
  // The widgets' sources and states are written on their replies first (src/capture/chatgpt/dil-state.ts).
  const view = root.ownerDocument.defaultView;
  if (view && root.isConnected) root.ownerDocument.dispatchEvent(new view.CustomEvent("brinfolio:dil"));
  const units = outermost(Array.from(root.querySelectorAll(UNIT)).filter(element => unitRole(element) && inConversation(element)));
  const replies = Array.from(root.querySelectorAll(REPLY_MARKER)).filter(inConversation)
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

export function inConversation(element: Element): boolean {
  return !element.closest("aside, nav, dialog, [role='dialog'], [role='complementary'], [hidden], [inert], [aria-hidden='true']");
}

export function conversationRoot(legacySelectors: string[]): Element | undefined {
  const visible = (element: Element) => {
    if (!inConversation(element)) return false;
    for (let at: Element | null = element; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.display === "none" || style.visibility === "hidden") return false;
    }
    return true;
  };
  const panels = Array.from(document.querySelectorAll(TIMELINE_SCROLLER)).filter(visible);
  const roots = panels.length ? panels : Array.from(document.querySelectorAll("main, [role='main']"))
    .filter(main => visible(main) && Array.from(main.querySelectorAll([UNIT, REPLY_MARKER, ...legacySelectors].join(","))).some(inConversation));
  const candidates = roots.filter(root => !roots.some(other => other !== root && root.contains(other)));
  if (candidates.length > 1) throw new Error("Plusieurs fils ChatGPT sont visibles. Ouvrez la conversation seule, puis relancez l’export.");
  return candidates[0];
}

export function isScrollableTimeline(root: Element): boolean {
  return root.matches(TIMELINE_SCROLLER) && root.scrollHeight > root.clientHeight;
}

const STALL_LIMIT = 3;

/**
 * Scrolls the thread from its newest end to its oldest, calling capture() at each step.
 * Works whichever way the scroller is laid out: it is column-reverse (scrollTop 0 is the
 * newest end, older history at negative offsets), and scroll offsets clamp to their range.
 */
export async function sweepTimeline(scroller: Element, capture: () => boolean | void, signal: AbortSignal): Promise<PreparationResult> {
  const originalTop = scroller.scrollTop;
  const warnings: string[] = [];
  await scrollAndSettle(scroller, Number.MAX_SAFE_INTEGER, 100);
  await layoutsDrawn(scroller, signal);
  // capture() returns true once the sweep has reached turns that are already archived.
  let joined = capture() === true;
  let stalled = 0;
  for (let steps = 0; !joined && stalled < STALL_LIMIT && !signal.aborted; steps += 1) {
    if (steps === 400) {
      warnings.push("FULL_SCROLL_LIMIT_REACHED");
      break;
    }
    const before = scroller.scrollTop;
    // At the oldest end the offset stops moving: wait longer for lazily loaded history.
    await scrollAndSettle(scroller, before - stepTowardOldest(scroller), stalled > 0 ? 400 : 100);
    await layoutsDrawn(scroller, signal);
    joined = capture() === true;
    stalled = Math.abs(scroller.scrollTop - before) < 1 ? stalled + 1 : 0;
  }
  scroller.scrollTo({ top: originalTop, behavior: "instant" });
  const reason = joined ? "Raccordé aux messages déjà archivés." : warnings.length
    ? "Limite de 400 étapes atteinte." : "Le panneau n’a plus avancé pendant trois étapes.";
  // Stalled at the oldest end: ChatGPT holds the whole thread, only mounting part of it.
  const startReached = !joined && stalled >= STALL_LIMIT;
  return { completed: warnings.length === 0, ...(startReached ? { startReached } : {}), warnings, reason };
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

/** A reply ChatGPT lays out (a diagram, a simulator): drawn only once on screen, after a deferred load. */
const LAYOUT = "[data-dil-source-message-id]";

/** A reply shown as its Markdown fallback while its layout loads, as src/capture/chatgpt/dil-state.ts marks it. */
const LAYOUT_LOADING = "[data-brinfolio-dil-loading]";

/**
 * Waits, up to maxMs, until the laid out replies in view are drawn: they come empty at first,
 * then as their Markdown fallback, and a snapshot taken then would hold them without their
 * layout. Those out of view are not waited for: the page does not draw them.
 */
async function layoutsDrawn(scroller: Element, signal: AbortSignal, maxMs = 5000): Promise<void> {
  const view = scroller.getBoundingClientRect();
  const visible = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.bottom > view.top && box.top < view.bottom;
  };
  const pending = () => {
    document.dispatchEvent(new CustomEvent("brinfolio:dil")); // marks the fallbacks shown now
    return Array.from(scroller.querySelectorAll(LAYOUT)).some((layout) => !layout.textContent?.trim() && visible(layout))
      || Array.from(scroller.querySelectorAll(LAYOUT_LOADING)).some(visible);
  };
  for (const deadline = Date.now() + maxMs; pending() && Date.now() < deadline && !signal.aborted;) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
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
      quiet();
      limit();
      resolve();
    };
    const observer = new MutationObserver(() => {
      quiet();
      quiet = later(quietMs, done);
    });
    let quiet = later(quietMs, done);
    const limit = later(maxMs, done);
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
/**
 * Messages in the order they are shown. The virtualized timeline reuses its slots: a turn
 * scrolled back into view may be mounted before older ones in the document (seen 2026-12:
 * questions 12-13 ahead of 6-9), each placed on screen by itself. The screen decides; an
 * element with no box of its own (display: contents, hidden) takes its nearest laid out
 * ancestor's place, or else the place of the one before it in the document.
 */
function chronological(elements: Element[]): Element[] {
  const inDocument = elements.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  let previous = -Infinity;
  const placed = inDocument.map((element, index) => {
    const top = placeOf(element) ?? previous;
    previous = top;
    return { element, index, top };
  });
  return placed.sort((a, b) => a.top - b.top || a.index - b.index).map((item) => item.element);
}

function placeOf(element: Element): number | undefined {
  for (let at: Element | null = element.closest(TURN) ?? element; at && at !== document.body; at = at.parentElement) {
    const top = boxTop(at);
    if (top !== undefined) return top;
  }
  return boxTop(element);
}

// Viewport top of an element's box; undefined when it has none (display: contents, not laid out).
function boxTop(element: Element): number | undefined {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0 ? rect.top : undefined;
}
