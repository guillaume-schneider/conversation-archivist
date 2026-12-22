/**
 * The settings' one pattern (library.css, .setting): what the setting does at the left, its
 * switch, list or button at the right, one row each in a .setting-list.
 */

let ids = 0;

export interface SettingRow {
  label: string;
  hint?: string | Node;
  /** A switch (from settingSwitch), a select or a button; labelled by the row's label. */
  control?: HTMLElement;
  className?: string;
}

export function settingRow({ label, hint, control, className }: SettingRow): HTMLElement {
  const row = document.createElement("div");
  row.className = "setting" + (className ? " " + className : "");
  const text = document.createElement("div");
  text.className = "setting-text";
  const input = control?.matches("input, select, button") ? control : control?.querySelector<HTMLElement>("input, select, button");
  const title = document.createElement(input && !input.matches("button") ? "label" : "p");
  title.className = "setting-label";
  title.textContent = label;
  if (input && title instanceof HTMLLabelElement) {
    input.id ||= "setting-" + ++ids;
    title.htmlFor = input.id;
  }
  text.append(title);
  if (hint !== undefined) {
    const p = document.createElement("p");
    p.className = "setting-hint";
    p.append(hint);
    text.append(p);
  }
  row.append(text);
  if (control) {
    control.classList.add("setting-control");
    row.append(control);
  }
  return row;
}

/** A switch around a checkbox: <label class="switch"><input role=switch><span class="switch-track"></span></label>. */
export function settingSwitch(input: HTMLInputElement): HTMLLabelElement {
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  const wrap = document.createElement("label");
  wrap.className = "switch";
  const track = document.createElement("span");
  track.className = "switch-track";
  track.setAttribute("aria-hidden", "true");
  wrap.append(input, track);
  return wrap;
}

/** A line at the foot of a list: what its settings come to. */
export function settingNote(text = ""): { row: HTMLElement; line: HTMLParagraphElement } {
  const row = document.createElement("div");
  row.className = "setting setting-note";
  const line = document.createElement("p");
  line.setAttribute("role", "status");
  line.textContent = text;
  row.append(line);
  return { row, line };
}
