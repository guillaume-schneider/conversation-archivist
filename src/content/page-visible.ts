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
  const visible = { configurable: true, get: () => "visible" };
  Object.defineProperty(Document.prototype, "visibilityState", visible);
  Object.defineProperty(Document.prototype, "webkitVisibilityState", visible);
  Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => false });
  Object.defineProperty(Document.prototype, "webkitHidden", { configurable: true, get: () => false });
  Document.prototype.hasFocus = () => true;
  for (const type of ["visibilitychange", "webkitvisibilitychange"]) {
    document.addEventListener(type, event => event.stopImmediatePropagation(), true);
  }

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
