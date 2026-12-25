import { translateText } from "../../shared/i18n";
import "./toast.css";

/**
 * Unified bottom-right toast notification system for transient action feedback across Brinfolio.
 * Slides in from the bottom-right, pauses auto-dismiss on hover/focus, and cleans up after exit.
 */

export type ToastTone = "ok" | "info" | "error";

export interface ToastOptions {
  tone?: ToastTone;
  /** Duration in milliseconds before auto-dismiss (default: 2800ms for ok/info, 5000ms for error). */
  duration?: number;
  doc?: Document;
}

const STACK_ID = "brinfolio-toast-stack";
const MAX_TOASTS = 3;
const SVG_NS = "http://www.w3.org/2000/svg";
const ERROR_HINT = /^(?:Échec|Erreur|Impossible)\b|impossible\s*:|illisibles?\s*:|non gardé|n’a pas pu|refusé/i;

function toastIcon(tone: ToastTone): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths: Record<ToastTone, string[]> = {
    ok: ["M20 6 9 17l-5-5"],
    info: ["M12 16v-4", "M12 8h.01", "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"],
    error: ["M12 9v4", "M12 17h.01", "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"]
  };
  for (const d of paths[tone]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function getStack(doc: Document): HTMLElement {
  let stack = doc.getElementById(STACK_ID);
  if (!stack) {
    stack = doc.createElement("div");
    stack.id = STACK_ID;
    stack.className = "bf-toast-stack";
    stack.setAttribute("aria-live", "polite");
    stack.setAttribute("aria-atomic", "false");
    doc.body.append(stack);
  }
  return stack;
}

export function inferToastTone(message: string): ToastTone {
  const text = message.trim();
  if (ERROR_HINT.test(text)) return "error";
  if (text.endsWith("…") || text.endsWith("...")) return "info";
  return "ok";
}

export function showToast(message: string, options: ToastOptions = {}): void {
  const doc = options.doc ?? globalThis.document;
  const textContent = translateText(message.trim());
  if (!doc?.body || !textContent) return;

  const tone: ToastTone = options.tone ?? inferToastTone(message.trim());
  const duration = options.duration ?? (tone === "error" ? 5000 : 2800);
  const stack = getStack(doc);

  // Cap stack height so rapid actions never pile up.
  while (stack.children.length >= MAX_TOASTS) {
    stack.firstElementChild?.remove();
  }

  const toast = doc.createElement("div");
  toast.className = "bf-toast";
  toast.dataset.tone = tone;
  toast.setAttribute("role", tone === "error" ? "alert" : "status");

  const icon = doc.createElement("span");
  icon.className = "bf-toast-icon";
  icon.append(toastIcon(tone));

  const text = doc.createElement("span");
  text.className = "bf-toast-text";
  text.textContent = textContent;

  const close = doc.createElement("button");
  close.type = "button";
  close.className = "bf-toast-close";
  close.textContent = "×";
  close.setAttribute("aria-label", "Fermer la notification");

  toast.append(icon, text, close);
  stack.append(toast);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const dismiss = () => {
    if (closed) return;
    closed = true;
    if (timer !== undefined) clearTimeout(timer);
    toast.classList.add("is-leaving");
    setTimeout(() => {
      toast.remove();
      if (!stack.children.length) stack.remove();
    }, 200);
  };

  const arm = () => {
    if (closed) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(dismiss, duration);
  };

  const pause = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  close.addEventListener("click", dismiss);
  toast.addEventListener("mouseenter", pause);
  toast.addEventListener("mouseleave", arm);
  toast.addEventListener("focusin", pause);
  toast.addEventListener("focusout", arm);

  arm();
}

const mirrored = new WeakSet<HTMLElement>();

/**
 * Mirrors writes to a `role="status"` element into bottom-right toasts while keeping the
 * underlying element in the DOM as a visually-hidden screen-reader live region.
 */
export function mirrorStatusToToasts(element: HTMLElement | null | undefined): void {
  if (!element || mirrored.has(element)) return;
  mirrored.add(element);
  element.classList.add("bf-toast-source");

  let lastShown = "";
  const doc = element.ownerDocument;
  const Observer = doc.defaultView?.MutationObserver ?? globalThis.MutationObserver;
  if (!Observer) return;

  const observer = new Observer(() => {
    const next = element.textContent?.trim() ?? "";
    if (!next) {
      lastShown = "";
      return;
    }
    if (next === lastShown) return;
    lastShown = next;
    const explicit = element.dataset.toastTone as ToastTone | undefined;
    delete element.dataset.toastTone;
    showToast(next, { tone: explicit ?? inferToastTone(next), doc });
  });
  observer.observe(element, { childList: true, characterData: true, subtree: true });
}
