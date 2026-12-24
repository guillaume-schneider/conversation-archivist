/**
 * « Choisir des messages… »: the conversation itself becomes the list to choose from. Each message
 * gets a box in its margin; a click on a message ticks it, Maj+clic ticks every message between it
 * and the last one clicked. A bar at the foot of the reading says how many and how heavy, and joins
 * them, or gives up (Échap too). Nothing is changed in the conversation.
 */

const styles = `
.thread.picking > article.message { cursor: pointer; user-select: none; -webkit-user-select: none; transition: background-color .14s ease, box-shadow .14s ease; border-radius: 14px; }
.thread.picking > article.message:hover { box-shadow: 0 0 0 8px var(--hover, #f2f2f2), 0 0 0 9px var(--border-strong, #bbb); }
.thread.picking > article.message.picked { background: var(--accent-wash, #e8f3ee); box-shadow: 0 0 0 8px var(--accent-wash, #e8f3ee), 0 0 0 10px var(--accent, #1d6b4f); }
.thread.picking > #relay { display: none; }
.pick-box { position: absolute; top: 10px; left: -48px; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; color: white; font: 700 14px/1 system-ui, sans-serif; background: var(--surface, #fff); border: 1.5px solid var(--border-strong, #999); border-radius: 7px; cursor: pointer; }
.pick-box[aria-checked="true"] { background: var(--accent-solid, #1d6b4f); border-color: var(--accent-solid, #1d6b4f); }
.pick-box:focus-visible { outline: 2px solid var(--accent, #1d6b4f); outline-offset: 2px; }
@media (max-width: 900px) { .pick-box { left: auto; right: 10px; } }
.pick-bar { position: sticky; bottom: 16px; z-index: 6; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 24px 0 0; padding: 11px 14px 11px 16px; font: 14px/1.4 system-ui, sans-serif; color: var(--text, #222); background: var(--surface, #fff); border: 1px solid var(--border-strong, #bbb); border-radius: 16px; box-shadow: 0 14px 36px color-mix(in oklch, var(--text, #000) 16%, transparent); }
.pick-bar-said { flex: 1 1 200px; min-width: 0; }
.pick-bar.has-controls .pick-bar-said { flex: 1 0 100%; }
.pick-bar-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 1 0 100%; }
.pick-bar-buttons { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; flex: none; }
.pick-bar-said strong { color: var(--text-strong, #000); }
.pick-bar-said small { display: block; font-size: 12px; color: var(--text-muted, #666); }
.pick-bar button { padding: 7px 14px; font: 600 13.5px/1.2 system-ui, sans-serif; color: var(--text, #222); background: none; border: 1px solid var(--border, #ccc); border-radius: 10px; cursor: pointer; white-space: nowrap; }
.pick-bar button:hover:enabled { background: var(--hover, #f0f0f0); }
.pick-bar select { height: 34px; padding: 0 10px; font: 500 13.5px/1.2 system-ui, sans-serif; color: var(--text, #222); background: var(--surface, #fff); border: 1px solid var(--border, #ccc); border-radius: 10px; cursor: pointer; max-width: 210px; }
.pick-bar select:hover { border-color: var(--border-strong, #999); }
.pick-bar-range { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-muted, #666); }
.pick-bar-range input { width: 130px; height: 34px; padding: 0 10px; font: 500 13.5px/1.2 system-ui, sans-serif; color: var(--text, #222); background: var(--surface, #fff); border: 1px solid var(--border, #ccc); border-radius: 10px; box-sizing: border-box; }
.pick-bar-range input:focus { outline: 2px solid var(--accent, #1d6b4f); outline-offset: -1px; }
.pick-bar .pick-join { color: white; background: var(--accent-solid, #1d6b4f); border-color: transparent; }
.pick-bar .pick-join:hover:enabled { background: var(--accent-solid-hover, #155a41); }
.pick-bar .pick-join:disabled { opacity: .5; cursor: default; }
`;

export interface PickerHandle {
  /** Currently selected 1-based message numbers, sorted ascending. */
  getSelection(): number[];
  /** Replaces the current selection and redraws the picker. */
  setSelection(numbers: Iterable<number>): void;
}

export interface MessagePicker {
  /** The conversation's message ids, in order: a message's number is its place here, from 1. */
  ids: string[];
  /** What the numbers chosen weigh, said in the bar: « ≈ 1 240 tokens ». */
  weigh(numbers: number[]): string;
  /** Joined: the numbers chosen, in order. */
  done(numbers: number[]): void;
  /** Given up, or ended from outside. */
  ended?(): void;
  /** Initially ticked 1-based message numbers. */
  initial?: number[];
  /** Prompt shown when no message is ticked yet. */
  prompt?: string;
  /** Secondary hint line shown when no message is ticked yet. */
  hint?: string;
  /** Primary button label (defaults to « Joindre »). */
  actionLabel?: string;
  /** Extra controls placed in the bar before the action buttons. */
  controls?: HTMLElement[];
  /** Called whenever the selection changes. */
  onChange?(numbers: number[], actionButton: HTMLButtonElement): void;
  /** Receives a handle to read or update the selection while picking is active. */
  onReady?(handle: PickerHandle): void;
}

/** Starts choosing in the reader `root`; returns what ends it without joining anything. */
export function pickMessages(root: ShadowRoot, picker: MessagePicker): () => void {
  const thread = root.querySelector<HTMLElement>(".thread");
  if (!thread) return () => {};
  if (!root.querySelector("style.picker")) {
    const style = document.createElement("style");
    style.className = "picker";
    style.textContent = styles;
    root.append(style);
  }
  const number = new Map(picker.ids.map((id, index) => [id, index + 1]));
  const articles = [...thread.querySelectorAll<HTMLElement>(":scope > article.message")].filter(article => number.has(article.id));
  const chosen = new Set<number>((picker.initial ?? []).filter(n => n >= 1 && n <= picker.ids.length));
  let last: number | undefined;
  thread.classList.add("picking");

  const bar = document.createElement("div");
  bar.className = "pick-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Choisir des messages");
  const said = document.createElement("p");
  said.className = "pick-bar-said";
  said.setAttribute("aria-live", "polite");
  said.style.margin = "0";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "pick-cancel";
  cancel.textContent = "Annuler";
  const join = document.createElement("button");
  join.type = "button";
  join.className = "pick-join";
  join.textContent = picker.actionLabel ?? "Joindre";
  if (picker.controls?.length) {
    bar.classList.add("has-controls");
    const controlsRow = document.createElement("div");
    controlsRow.className = "pick-bar-controls";
    const buttonsGroup = document.createElement("div");
    buttonsGroup.className = "pick-bar-buttons";
    buttonsGroup.append(cancel, join);
    controlsRow.append(...picker.controls, buttonsGroup);
    bar.append(said, controlsRow);
  } else {
    bar.append(said, cancel, join);
  }
  thread.append(bar);

  const boxes = articles.map(article => {
    const box = document.createElement("button");
    box.type = "button";
    box.className = "pick-box";
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", "false");
    box.setAttribute("aria-label", "Choisir le message " + number.get(article.id));
    article.prepend(box);
    return box;
  });

  function draw() {
    articles.forEach((article, index) => {
      const on = chosen.has(number.get(article.id)!);
      article.classList.toggle("picked", on);
      boxes[index]!.setAttribute("aria-checked", String(on));
      boxes[index]!.textContent = on ? "✓" : "";
    });
    const numbers = [...chosen].sort((a, b) => a - b);
    said.replaceChildren();
    if (!numbers.length) {
      said.append(Object.assign(document.createElement("strong"), { textContent: picker.prompt ?? "Cliquez les messages à joindre" }),
        Object.assign(document.createElement("small"), { textContent: picker.hint ?? "Maj+clic pour tous ceux entre deux. Échap pour annuler." }));
    } else {
      said.append(Object.assign(document.createElement("strong"), { textContent: numbers.length + (numbers.length > 1 ? " messages" : " message") }),
        " · " + picker.weigh(numbers));
    }
    join.disabled = !numbers.length;
    picker.onChange?.(numbers, join);
  }

  function toggle(article: HTMLElement, range: boolean) {
    const at = number.get(article.id)!;
    if (range && last !== undefined) {
      const on = !chosen.has(at) || chosen.has(last);
      for (let each = Math.min(last, at); each <= Math.max(last, at); each++) {
        if (on) chosen.add(each);
        else chosen.delete(each);
      }
    } else if (chosen.has(at)) chosen.delete(at);
    else chosen.add(at);
    last = at;
    draw();
  }

  // Left-click + drag across messages paints them on (or off if starting on an already picked message).
  const win = root.ownerDocument.defaultView ?? window;
  let suppressNextClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | undefined;
  let cancelDrag: (() => void) | undefined;

  const targetOf = (event: Event): EventTarget | null =>
    (typeof event.composedPath === "function" ? event.composedPath()[0] : undefined) ?? event.target;

  const messageNumberAt = (event: MouseEvent): number | undefined => {
    const direct = (targetOf(event) as Element | null)?.closest?.("article.message") as HTMLElement | null;
    if (direct && number.has(direct.id)) return number.get(direct.id);
    let closest: { num: number; distance: number } | undefined;
    for (const article of articles) {
      const rect = article.getBoundingClientRect();
      if (rect.height === 0 && rect.width === 0) continue;
      if (event.clientY >= rect.top && event.clientY <= rect.bottom) return number.get(article.id);
      const distance = event.clientY < rect.top ? rect.top - event.clientY : event.clientY - rect.bottom;
      if (!closest || distance < closest.distance) closest = { num: number.get(article.id)!, distance };
    }
    return closest?.num;
  };

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || event.shiftKey) return;
    const target = targetOf(event) as Element | null;
    const article = target?.closest?.("article.message") as HTMLElement | null;
    if (!article || !articles.includes(article)) return;
    if (!target?.closest(".pick-box") && target?.closest("a, button, input, textarea, select, summary")) return;
    const startNumber = number.get(article.id)!;
    const startX = event.clientX;
    const startY = event.clientY;
    const baseSelection = new Set(chosen);
    const paintOn = !baseSelection.has(startNumber);
    let dragging = false;
    let lastDragged = startNumber;

    const applyRange = (endNumber: number) => {
      chosen.clear();
      for (const n of baseSelection) chosen.add(n);
      const low = Math.min(startNumber, endNumber);
      const high = Math.max(startNumber, endNumber);
      for (let n = low; n <= high; n++) {
        if (paintOn) chosen.add(n);
        else chosen.delete(n);
      }
      lastDragged = endNumber;
      draw();
    };

    const onMove = (moveEvent: MouseEvent) => {
      if (moveEvent.buttons !== 0 && (moveEvent.buttons & 1) === 0) {
        finish();
        return;
      }
      const current = messageNumberAt(moveEvent);
      const moved = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) >= 6;
      if (!dragging) {
        if (!moved && (current === undefined || current === startNumber)) return;
        dragging = true;
        suppressNextClick = true;
      }
      if (current !== undefined) applyRange(current);
    };

    const finish = () => {
      win.removeEventListener("mousemove", onMove, true);
      win.removeEventListener("mouseup", onUp, true);
      cancelDrag = undefined;
      if (dragging) {
        last = lastDragged;
        if (suppressTimer) clearTimeout(suppressTimer);
        suppressTimer = setTimeout(() => { suppressNextClick = false; }, 0);
      }
    };

    const onUp = (upEvent: MouseEvent) => {
      if (upEvent.button !== 0) return;
      const endNumber = messageNumberAt(upEvent);
      if (dragging && endNumber !== undefined) applyRange(endNumber);
      finish();
    };

    cancelDrag?.();
    cancelDrag = finish;
    win.addEventListener("mousemove", onMove, true);
    win.addEventListener("mouseup", onUp, true);
  };

  // A click on a message ticks it; not a link, a tool, or the end of a drag.
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element;
    const article = target.closest?.("article.message") as HTMLElement | null;
    if (!article || !articles.includes(article)) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!target.closest(".pick-box") && target.closest("a, button, input, textarea, select, summary")) return;
    const holder = root as ShadowRoot & { getSelection?: () => Selection | null };
    const selection = holder.getSelection?.() ?? document.getSelection();
    if (!target.closest(".pick-box") && selection && !selection.isCollapsed && selection.toString().trim()) return;
    event.preventDefault();
    event.stopPropagation();
    toggle(article, event.shiftKey);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    stop();
  };
  thread.addEventListener("mousedown", onMouseDown);
  thread.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKey);

  let stopped = false;
  function stop(joined?: number[]) {
    if (stopped) return;
    stopped = true;
    cancelDrag?.();
    if (suppressTimer) clearTimeout(suppressTimer);
    thread!.classList.remove("picking");
    thread!.removeEventListener("mousedown", onMouseDown);
    thread!.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey);
    for (const box of boxes) box.remove();
    for (const article of articles) article.classList.remove("picked");
    bar.remove();
    if (joined) picker.done(joined);
    else picker.ended?.();
  }
  cancel.onclick = () => stop();
  join.onclick = () => stop([...chosen].sort((a, b) => a - b));
  picker.onReady?.({
    getSelection: () => [...chosen].sort((a, b) => a - b),
    setSelection: numbers => {
      chosen.clear();
      for (const n of numbers) {
        if (n >= 1 && n <= picker.ids.length) chosen.add(n);
      }
      draw();
    }
  });
  draw();
  (boxes[0] ?? join).focus({ preventScroll: true });
  return () => stop();
}
