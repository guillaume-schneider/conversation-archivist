import { renderMarkdown } from "../../shared/markdown-render";

/**
 * A reply as the site writes it, in the archives page: the site's text comes by bursts (each look
 * at its page), shown here at a steady pace that catches up with what has come; and the page
 * follows that end as it grows, unless the person scrolls up to read, until they come back down.
 *
 * Brinfolio's way of showing it (live-motion.css): a thread is woven down the reply's margin as it is
 * written (.live-weaving), the words just written come in the accent's ink that dries into the
 * text's colour (.live-ink), and the thread ties a knot once the site is done (.live-knotted).
 */
/** How long a word's ink takes to dry, in ms (live-motion.css, live-ink). */
export const INK_MS = 900;

export interface LiveWriter {
  /** The whole text written so far (Markdown). */
  write(markdown: string): void;
  /** The site is done: the rest is shown, then this HTML if given, and the thread ties its knot. */
  finish(html?: string): void;
  /** Stops, as it stands (the turn is removed or replaced). */
  stop(): void;
}

export interface LiveWriterOptions {
  /** The bottom edge, in the window, the text's end is kept above (the composer's top). */
  limit?: () => number;
  /** Shown at once and followed without easing (prefers-reduced-motion). */
  instant?: boolean;
  /** Follow only this answer's own scrollbar in a multi-answer view. */
  scrollInside?: boolean;
  onFinish?: () => void;
  /** Characters a second at the least, and the time to catch up with the rest. */
  minRate?: number;
  catchUp?: number;
  frame?: (callback: (time: number) => void) => unknown;
}

export function liveWriter(section: HTMLElement, options: LiveWriterOptions = {}): LiveWriter {
  const doc = section.ownerDocument;
  const view = doc.defaultView ?? window;
  const instant = options.instant ?? view.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const minRate = options.minRate ?? 90;
  const catchUp = options.catchUp ?? 1.1;
  const frame = options.frame ?? ((callback: (time: number) => void) => view.requestAnimationFrame(callback));
  const article = section.closest("article") ?? section;
  article.classList.add("live-weaving");
  /** The parts of the text written lately, by their place in it, and when: their ink still drying. */
  let inked: { from: number; to: number; at: number }[] = [];
  let length = 0;
  let target = "";
  let shown = 0;
  let drawn = -1;
  let last = 0;
  let running = false;
  let ended = false;
  let finalHtml: string | undefined;
  let stopped = false;
  let following = true;

  const draw = (time: number) => {
    const count = Math.floor(shown);
    if (count === drawn) return;
    drawn = count;
    section.replaceChildren(renderMarkdown(target.slice(0, count), doc));
    const now = section.textContent?.length ?? 0;
    if (now > length) inked.push({ from: length, to: now, at: time });
    length = now;
    inked = inked.filter(part => time - part.at < INK_MS && part.from < now);
    if (!instant) for (const part of inked) ink(section, part.from, Math.min(part.to, now), time - part.at);
  };

  /** Brings the end of the text into view, a part of the way at each frame. */
  const follow = (): boolean => {
    if (!following || !section.isConnected) return false;
    const end = section.getBoundingClientRect().bottom;
    const limit = options.limit?.() ?? view.innerHeight - 24;
    const over = end - limit;
    if (over <= 1) return false;
    view.scrollBy(0, instant ? over : Math.max(1, Math.ceil(over * 0.22)));
    return true;
  };

  const tick = (time: number) => {
    if (stopped || !section.isConnected) return stop();
    const elapsed = last ? Math.min(100, time - last) : 16;
    last = time;
    const behind = target.length - shown;
    if (behind > 0) shown = instant ? target.length : Math.min(target.length, shown + Math.max(minRate, behind / catchUp) * elapsed / 1000);
    const pinned = options.scrollInside && section.scrollHeight - section.clientHeight - section.scrollTop <= 8;
    draw(time);
    if (pinned) section.scrollTop = section.scrollHeight;
    const scrolling = !options.scrollInside && follow();
    if (ended && shown >= target.length && !scrolling) return done();
    if (shown < target.length || scrolling) frame(tick);
    else {
      running = false;
      last = 0;
    }
  };
  const run = () => {
    if (running || stopped) return;
    running = true;
    frame(tick);
  };

  const done = () => {
    running = false;
    if (finalHtml) section.innerHTML = finalHtml;
    // The thread ties its knot.
    article.classList.replace("live-weaving", "live-knotted");
    detach();
    options.onFinish?.();
  };

  // The person scrolls up: they read, the page stays; back at the end, it follows again.
  const away = (event: Event) => {
    if (event.type !== "wheel" || (event as WheelEvent).deltaY < 0) following = false;
  };
  const keys = (event: KeyboardEvent) => {
    if (["PageUp", "ArrowUp", "Home"].includes(event.key)) following = false;
  };
  const back = () => {
    if (following) return;
    const end = section.getBoundingClientRect().bottom;
    if (end <= (options.limit?.() ?? view.innerHeight - 24) + 8) {
      following = true;
      run();
    }
  };
  if (!options.scrollInside) {
    view.addEventListener("wheel", away, { passive: true });
    view.addEventListener("touchmove", away, { passive: true });
    view.addEventListener("keydown", keys);
    view.addEventListener("scroll", back, { passive: true });
  }
  const detach = () => {
    if (options.scrollInside) return;
    view.removeEventListener("wheel", away);
    view.removeEventListener("touchmove", away);
    view.removeEventListener("keydown", keys);
    view.removeEventListener("scroll", back);
  };
  const stop = () => {
    stopped = true;
    running = false;
    article.classList.remove("live-weaving");
    detach();
  };

  return {
    write(markdown: string) {
      if (stopped || ended) return;
      target = markdown;
      // Rewritten by the site before what is shown: shown again from there.
      if (shown > target.length) shown = target.length;
      drawn = -1;
      run();
    },
    finish(html?: string) {
      if (stopped || ended) return;
      ended = true;
      finalHtml = html || undefined;
      drawn = -1;
      run();
    },
    stop
  };
}

/**
 * Wraps the text from `from` to `to` (places in the section's text) in ink, already `age` ms into
 * its drying: drawn again at each frame, a word goes on drying where it was.
 */
function ink(section: Element, from: number, to: number, age: number): void {
  if (to <= from) return;
  const doc = section.ownerDocument;
  const walker = doc.createTreeWalker(section, 4 /* NodeFilter.SHOW_TEXT */);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);
  let at = 0;
  for (const text of texts) {
    const start = at;
    const end = at + text.data.length;
    at = end;
    if (end <= from || start >= to || (text.parentElement?.classList.contains("live-ink") ?? false)) continue;
    let part = text;
    if (from > start) part = part.splitText(from - start);
    if (to < end) part.splitText(to - Math.max(start, from));
    if (!part.data.trim()) continue;
    const span = doc.createElement("span");
    span.className = "live-ink";
    span.style.animationDelay = -Math.round(age) + "ms";
    part.replaceWith(span);
    span.append(part);
  }
}

/** Relay HTML is already sanitized by the capture adapter. Keep it until the last ink frame. */
export function liveResponse(section: HTMLElement, options: LiveWriterOptions) {
  const writer = liveWriter(section, options);
  let latest = "";
  return {
    write(html: string, markdown: string) {
      latest = html;
      if (markdown) writer.write(markdown);
      else if (html) section.innerHTML = html;
    },
    finish() { writer.finish(latest); },
    stop: writer.stop
  };
}

export function markArchived(reply: HTMLElement) {
  reply.classList.add("bf-just-kept");
  const badge = document.createElement("span");
  badge.className = "kept-badge";
  badge.textContent = "Archivée";
  reply.querySelector("header, .compare-bar, small")?.append(badge);
  setTimeout(() => {
    reply.classList.remove("bf-just-kept");
    badge.remove();
  }, 2800);
}
