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
  drawnNot = reallyHidden;
  unchainTimers(reallyHidden);
  watchIntersections(reallyHidden);
  runFrames();
  runIdle(reallyHidden);
  answerDiagnosis(reallyHidden);
}

/** What this script did in the page, for « Diagnostiquer le site » (capture/diagnose.ts). */
const done = { frames: 0, idle: 0, beats: 0 };

/**
 * The site's work « when the page is idle » (Angular's deferred parts: Gemini's model picker):
 * a page not drawn for ten seconds has no idle time any more, and that work never comes. There,
 * it runs on a timer, given the time an idle moment would give.
 */
function runIdle(reallyHidden: () => boolean): void {
  if (typeof window.requestIdleCallback !== "function" || typeof window.cancelIdleCallback !== "function") return;
  const nativeRequest = window.requestIdleCallback.bind(window);
  const nativeCancel = window.cancelIdleCallback.bind(window);
  const pending = new Map<number, { timer?: number; idle: number }>();
  let next = 0;
  window.requestIdleCallback = (callback, options) => {
    const id = ++next;
    const entry: { timer?: number; idle: number } = { idle: 0 };
    const run = (deadline: IdleDeadline) => {
      if (!pending.delete(id)) return;
      if (entry.timer !== undefined) clearTimeout(entry.timer);
      nativeCancel(entry.idle);
      callback(deadline);
    };
    entry.idle = nativeRequest(run, options);
    pending.set(id, entry);
    if (reallyHidden()) {
      entry.timer = window.setTimeout(() => {
        done.idle++;
        const start = performance.now();
        run({ didTimeout: false, timeRemaining: () => Math.max(0, 50 - (performance.now() - start)) });
      }, 50);
    }
    return id;
  };
  window.cancelIdleCallback = id => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    nativeCancel(entry.idle);
  };
}

/** Says, when the diagnosis asks, that this script runs here and what it did. */
function answerDiagnosis(reallyHidden: () => boolean): void {
  document.addEventListener("archivist-diagnose", () => {
    const said = "actif, " + (reallyHidden() ? "page non dessinée" : "page dessinée") + ", page chargée depuis " +
      Math.round(performance.now() / 1000) + " s, " + done.frames + " image(s) et " + done.idle + " moment(s) d’inactivité simulés, " + done.beats + " battement(s) reçus";
    document.dispatchEvent(new CustomEvent("archivist-diagnose-reply", { detail: said }));
  });
}

/**
 * A page hidden for more than five minutes has its timers set from other timers (a chain: the
 * frames below, the site's own rendering) woken once a minute only, and Gemini then takes minutes
 * to build its model picker. A timer set from a posted message is no chain: there, while the page
 * is not drawn, each timer is set that way, and wakes at most a second late instead of a minute.
 */
function unchainTimers(reallyHidden: () => boolean): void {
  if (typeof MessageChannel !== "function") return;
  const nativeSet = window.setTimeout.bind(window);
  const nativeClear = window.clearTimeout.bind(window);
  const nativeRepeat = window.setInterval.bind(window);
  const nativeClearRepeat = window.clearInterval.bind(window);
  const channel = new MessageChannel();
  const hops: (() => void)[] = [];
  channel.port1.onmessage = () => hops.shift()?.();
  /**
   * Each timer: when it is due, its browser timer (undefined while it waits for its posted
   * message), and its run, once only whoever calls it first (its browser timer or a beat).
   */
  interface Armed { due: number; native?: number; run: () => void }
  const timers = new Map<number, Armed>();
  let next = 1e9; // apart from the browser's own numbers
  const arm = (id: number, callback: () => void, ms: number) => {
    const entry: Armed = {
      due: performance.now() + ms,
      run: () => {
        if (timers.get(id) !== entry) return;
        if (entry.native !== undefined) nativeClear(entry.native);
        callback();
      }
    };
    timers.set(id, entry);
    if (!reallyHidden()) {
      entry.native = nativeSet(entry.run, ms);
      return;
    }
    hops.push(() => { if (timers.get(id) === entry) entry.native = nativeSet(entry.run, ms); });
    channel.port2.postMessage(0);
  };
  // A page the browser does not draw has its timers woken once a second at most: the beats the
  // archives page sends while it follows this one (see onBeat) run those due meanwhile.
  onBeat(() => {
    const now = performance.now();
    for (const entry of Array.from(timers.values())) if (entry.due <= now) entry.run();
  });
  const call = (handler: TimerHandler, args: unknown[]) => {
    if (typeof handler === "function") (handler as (...rest: unknown[]) => void)(...args);
  };
  type SetTimer = (handler: TimerHandler, ms?: number, ...args: unknown[]) => number;
  const setTimer: SetTimer = (handler, ms = 0, ...args) => {
    if (typeof handler !== "function") return nativeSet(handler, ms, ...args); // code as text: the browser's
    const id = ++next;
    arm(id, () => { timers.delete(id); call(handler, args); }, ms);
    return id;
  };
  const setRepeat: SetTimer = (handler, ms = 0, ...args) => {
    if (typeof handler !== "function") return nativeRepeat(handler, ms, ...args);
    const id = ++next;
    const tick = () => {
      if (!timers.has(id)) return;
      arm(id, tick, ms);
      call(handler, args);
    };
    arm(id, tick, ms);
    return id;
  };
  const clear = (id?: number) => {
    if (id === undefined) return;
    if (!timers.has(id)) {
      nativeClear(id);
      nativeClearRepeat(id);
      return;
    }
    const entry = timers.get(id);
    timers.delete(id);
    if (entry?.native !== undefined) nativeClear(entry.native);
  };
  window.setTimeout = setTimer as typeof window.setTimeout;
  window.setInterval = setRepeat as typeof window.setInterval;
  window.clearTimeout = clear as typeof window.clearTimeout;
  window.clearInterval = clear as typeof window.clearInterval;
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
    check(delay = 100): void {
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
        // The browser looks again at each frame; here, every quarter second while it does not draw.
        if (reallyHidden() && this.targets.size) this.check(250);
      }, delay);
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
  const pending = new Map<number, { timer: number; frame: number; callback: FrameRequestCallback }>();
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
    pending.set(id, { timer: window.setTimeout(() => { done.frames++; run(performance.now()); }, 50), frame: nativeRequest(run), callback });
    return id;
  };
  window.cancelAnimationFrame = id => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    nativeCancel(entry.frame);
  };
  // A beat is a frame: those asked for since the last one run together, as the browser runs them.
  onBeat(() => {
    if (!pending.size) return;
    done.frames++;
    const time = performance.now();
    for (const [id, entry] of Array.from(pending)) {
      if (pending.get(id) !== entry) continue;
      pending.delete(id);
      clearTimeout(entry.timer);
      nativeCancel(entry.frame);
      entry.callback(time);
    }
  });
}

/**
 * The archives page, while it follows this page (a reply being written, a conversation loading),
 * sends it a beat every few hundredths of a second (capture/content-script.ts passes it on as
 * this event): unlike the page's timers, the browser does not hold those back.
 */
const beats: (() => void)[] = [];
/** Whether the browser really does not draw the page: when it does, it runs frames and timers itself. */
let drawnNot: () => boolean = () => false;
function onBeat(listener: () => void): void {
  if (!beats.length) document.addEventListener("archivist-beat", () => {
    if (!drawnNot()) return;
    done.beats++;
    for (const beat of beats) {
      try { beat(); } catch (error) { setTimeout(() => { throw error; }); }
    }
  });
  beats.push(listener);
}

if (marked()) seeAlways();
