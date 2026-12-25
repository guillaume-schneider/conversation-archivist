/**
 * Resizable right side panels (#reader-analyst and #reader-memory) in the reader view.
 * Renders a single accessible drag handle on the seam of grid column 2 so panel re-renders
 * never detach it, with live rAF drag, double-click reset, keyboard control, and persistence.
 */

const STORAGE_KEY = "brinfolio.reader.panel-width";
export const PANEL_MIN_WIDTH = 280;
export const PANEL_MAX_RATIO = 0.72;
export const PANEL_MIN_CONTENT = 320;
const KEY_STEP = 28;

export function clampPanelWidth(width: number, viewportWidth: number): number {
  const maxByViewport = Math.min(viewportWidth * PANEL_MAX_RATIO, viewportWidth - PANEL_MIN_CONTENT);
  const max = Math.max(PANEL_MIN_WIDTH, Math.floor(maxByViewport));
  return Math.round(Math.min(max, Math.max(PANEL_MIN_WIDTH, width)));
}

export function readStoredPanelWidth(storage: Storage | undefined = globalThis.localStorage): number | undefined {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value >= PANEL_MIN_WIDTH ? value : undefined;
  } catch {
    return undefined;
  }
}

export function writeStoredPanelWidth(width: number | undefined, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    if (width === undefined) storage?.removeItem(STORAGE_KEY);
    else storage?.setItem(STORAGE_KEY, String(Math.round(width)));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export interface PanelResizeHandle {
  handle: HTMLDivElement;
  setWidth: (width: number | undefined) => void;
  getWidth: () => number | undefined;
}

export function attachPanelResize(reader: HTMLElement): PanelResizeHandle {
  const existing = reader.querySelector<HTMLDivElement>(".panel-resize-handle");
  existing?.remove();

  const handle = document.createElement("div");
  handle.className = "panel-resize-handle";
  handle.setAttribute("role", "separator");
  handle.tabIndex = 0;
  handle.setAttribute("aria-orientation", "vertical");
  handle.setAttribute("aria-label", "Largeur du panneau latéral");
  handle.title = "Tirer pour régler la largeur · double-clic : largeur par défaut";
  reader.append(handle);

  let current: number | undefined = readStoredPanelWidth();

  const syncAria = (width: number | undefined) => {
    const vw = window.innerWidth || 1280;
    const max = clampPanelWidth(vw, vw);
    handle.setAttribute("aria-valuemin", String(PANEL_MIN_WIDTH));
    handle.setAttribute("aria-valuemax", String(max));
    if (width !== undefined) {
      handle.setAttribute("aria-valuenow", String(width));
      handle.setAttribute("aria-valuetext", `${width} pixels`);
    } else {
      handle.removeAttribute("aria-valuenow");
      handle.setAttribute("aria-valuetext", "Largeur par défaut");
    }
  };

  const applyWidth = (width: number | undefined, persist = true) => {
    if (width === undefined) {
      current = undefined;
      reader.style.removeProperty("--reader-panel-width");
      if (persist) writeStoredPanelWidth(undefined);
      syncAria(undefined);
      return;
    }
    const clamped = clampPanelWidth(width, window.innerWidth || 1280);
    current = clamped;
    reader.style.setProperty("--reader-panel-width", `${clamped}px`);
    if (persist) writeStoredPanelWidth(clamped);
    syncAria(clamped);
  };

  if (current !== undefined) applyWidth(current, false);
  else syncAria(undefined);

  const activePanelWidth = (): number => {
    if (current !== undefined) return current;
    const open = reader.querySelector<HTMLElement>("#reader-analyst:not([hidden]), #reader-memory:not([hidden])");
    return Math.round(open?.getBoundingClientRect().width || 420);
  };

  handle.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    event.preventDefault();
    try { handle.setPointerCapture(event.pointerId); } catch { /* synthetic pointer event */ }

    const startX = event.clientX;
    const startWidth = activePanelWidth();
    const initialStored = current;
    let pending = startWidth;
    let rafId = 0;

    document.body.classList.add("panel-resizing");
    handle.classList.add("dragging");

    const flush = () => {
      rafId = 0;
      applyWidth(pending, false);
    };

    const onMove = (move: PointerEvent) => {
      // Panel is on the right: dragging left (smaller clientX) widens the panel.
      pending = startWidth + (startX - move.clientX);
      if (typeof requestAnimationFrame === "function") {
        if (!rafId) rafId = requestAnimationFrame(flush);
      } else {
        flush();
      }
    };

    const onEnd = (end: PointerEvent) => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onEnd);
      handle.removeEventListener("pointercancel", onEnd);
      if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      document.body.classList.remove("panel-resizing");
      handle.classList.remove("dragging");
      if (end.type === "pointercancel") {
        applyWidth(initialStored, false);
        return;
      }
      applyWidth(pending, true);
    };

    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onEnd);
    handle.addEventListener("pointercancel", onEnd);
  });

  handle.addEventListener("dblclick", () => applyWidth(undefined, true));

  handle.addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      applyWidth(activePanelWidth() + KEY_STEP, true);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      applyWidth(activePanelWidth() - KEY_STEP, true);
    } else if (event.key === "Home") {
      event.preventDefault();
      applyWidth(undefined, true);
    } else if (event.key === "End") {
      event.preventDefault();
      const vw = window.innerWidth || 1280;
      applyWidth(clampPanelWidth(vw, vw), true);
    }
  });

  return {
    handle,
    setWidth: width => applyWidth(width, true),
    getWidth: () => current
  };
}
