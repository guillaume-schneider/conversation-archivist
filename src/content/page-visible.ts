/**
 * Runs in the page itself, before the site's scripts, in the windows the extension opens behind
 * the others (updates, « Répondre »).
 *
 * A window wholly covered by others counts as hidden: the browser stops drawing it, so it never
 * calls the site's animation frames, and the sites wait to be seen before they load a
 * conversation or show a reply. In those windows only, this tells the site it is seen, and runs
 * its animation frames on a timer when the browser does not.
 *
 * Those windows are known by a mark the extension adds to the address they open (#archivist-relay):
 * it is taken off at once, before the site reads its address, and remembered for the tab's
 * lifetime in its session storage. The person's own tabs never carry it, and are left alone.
 */
const MARK = "archivist-relay";

function marked(): boolean {
  try {
    if (location.hash === "#" + MARK) {
      sessionStorage.setItem(MARK, "1");
      history.replaceState(history.state, "", location.href.slice(0, location.href.indexOf("#")));
    }
    return sessionStorage.getItem(MARK) === "1";
  } catch {
    return false; // storage refused: leave the page as it is
  }
}

function seeAlways(): void {
  // The browser's own answer, kept to know when it really does not draw the page.
  const nativeState = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState")?.get;
  const reallyHidden = () => nativeState?.call(document) === "hidden";
  const visible = { configurable: true, get: () => "visible" };
  Object.defineProperty(Document.prototype, "visibilityState", visible);
  Object.defineProperty(Document.prototype, "webkitVisibilityState", visible);
  Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => false });
  Object.defineProperty(Document.prototype, "webkitHidden", { configurable: true, get: () => false });
  Document.prototype.hasFocus = () => true;
  for (const type of ["visibilitychange", "webkitvisibilitychange"]) {
    document.addEventListener(type, event => event.stopImmediatePropagation(), true);
  }
  watchIntersections(reallyHidden);
  runFrames();
}

/**
 * What is on screen: the browser tells it while drawing, so not in a page it does not draw, and the
 * sites that build a part once it shows (Gemini's model picker) never build it. There, the
 * observers are told from where the elements lie, when they start watching and on each scroll.
 */
function watchIntersections(reallyHidden: () => boolean): void {
  const Native = window.IntersectionObserver;
  if (typeof Native !== "function") return;
  const live = new Set<Watcher>();
  class Watcher extends Native {
    private readonly targets = new Set<Element>();
    /** What each target was last told: on screen or not. */
    private readonly told = new Map<Element, boolean>();
    private readonly tell: IntersectionObserverCallback;
    private readonly area: Element | Document | null | undefined;
    private due: number | undefined;

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
      super(callback, options);
      this.tell = callback;
      this.area = options?.root;
    }

    override observe(target: Element): void {
      super.observe(target);
      this.targets.add(target);
      this.told.delete(target);
      live.add(this);
      this.check();
    }

    override unobserve(target: Element): void {
      super.unobserve(target);
      this.targets.delete(target);
      this.told.delete(target);
    }

    override disconnect(): void {
      super.disconnect();
      this.targets.clear();
      this.told.clear();
      live.delete(this);
    }

    /** Soon, and once for many calls: tells what changed since last told, if the page is not drawn. */
    check(): void {
      if (this.due !== undefined) return;
      this.due = window.setTimeout(() => {
        this.due = undefined;
        if (!reallyHidden() || !this.targets.size) return;
        const view = this.area instanceof Element ? this.area.getBoundingClientRect() : new DOMRect(0, 0, innerWidth, innerHeight);
        const entries: IntersectionObserverEntry[] = [];
        for (const target of this.targets) {
          const box = target.getBoundingClientRect();
          const left = Math.max(box.left, view.left), right = Math.min(box.right, view.right);
          const top = Math.max(box.top, view.top), bottom = Math.min(box.bottom, view.bottom);
          const meets = target.isConnected && left <= right && top <= bottom;
          if (this.told.get(target) === meets) continue;
          this.told.set(target, meets);
          const shared = meets ? new DOMRect(left, top, right - left, bottom - top) : new DOMRect();
          const area = box.width * box.height;
          entries.push({
            target, time: performance.now(), rootBounds: view, boundingClientRect: box, intersectionRect: shared, isIntersecting: meets,
            intersectionRatio: meets ? (area ? (shared.width * shared.height) / area : 1) : 0
          } as IntersectionObserverEntry);
        }
        if (entries.length) this.tell(entries, this);
      }, 100);
    }
  }
  window.IntersectionObserver = Watcher;
  addEventListener("scroll", () => { for (const watcher of live) watcher.check(); }, { capture: true, passive: true });
}

function runFrames(): void {
  // Animation frames: the browser's when it draws, a timer's when it does not, whichever comes first.
  if (typeof window.requestAnimationFrame !== "function" || typeof window.cancelAnimationFrame !== "function") return;
  const nativeRequest = window.requestAnimationFrame.bind(window);
  const nativeCancel = window.cancelAnimationFrame.bind(window);
  const pending = new Map<number, { timer: number; frame: number }>();
  let next = 0;
  window.requestAnimationFrame = callback => {
    const id = ++next;
    const run = (time: number) => {
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      clearTimeout(entry.timer);
      nativeCancel(entry.frame);
      callback(time);
    };
    pending.set(id, { timer: window.setTimeout(() => run(performance.now()), 50), frame: nativeRequest(run) });
    return id;
  };
  window.cancelAnimationFrame = id => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    nativeCancel(entry.frame);
  };
}

if (marked()) seeAlways();
