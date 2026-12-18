import { estimateTokens } from "../export/ai-exporter";

/**
 * One window for gathering what the list shows into a single text: « Format IA » of the
 * conversations shown, or « Composer un folio » of the brins shown. Each item can be left out;
 * the text below is exactly what is copied, saved or sent to a new conversation.
 */

export interface GatherItem {
  id: string;
  /** Its main line: a title, a quoted passage. */
  label: string;
  /** Under it: where it comes from, a size. */
  detail: string;
}

export type FolioFormat = "ai" | "markdown";

export interface GatherChoice {
  ids: string[];
  /** The folio's title, as typed (folio only). */
  title: string;
  format: FolioFormat;
}

export interface GatherOptions {
  heading: string;
  intro: string;
  items: GatherItem[];
  /** A folio: its title can be changed, and it is given for an AI or readable. */
  folio?: { title: string };
  text(choice: GatherChoice): string;
  fileName(choice: GatherChoice): string;
  copy(text: string): Promise<void>;
  save(name: string, text: string): void;
  /** Starts a new conversation whose first message is this text. */
  start(text: string): void;
  /** Keeps the folio, to change it later (folio only). */
  keep?(choice: GatherChoice): void;
}

/** The longest preview shown: the whole text is still what is copied or saved. */
export const PREVIEW = 30000;

export function openGather(dialog: HTMLDialogElement, options: GatherOptions): void {
  const doc = dialog.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };

  const heading = make("h2", "", options.heading);
  heading.id = "gather-title";
  const intro = make("p", "gather-intro", options.intro);

  const settings = make("div", "gather-settings");
  let titleInput: HTMLInputElement | undefined;
  let format: FolioFormat = "ai";
  if (options.folio) {
    const label = make("label", "gather-name", "Titre ");
    titleInput = make("input");
    titleInput.value = options.folio.title;
    titleInput.maxLength = 120;
    titleInput.autocomplete = "off";
    label.append(titleInput);
    const formats = make("div", "gather-formats");
    formats.setAttribute("role", "radiogroup");
    formats.setAttribute("aria-label", "Format");
    for (const [value, text, title] of [
      ["ai", "Pour une IA", "Balisé, avec la source de chaque brin : à coller dans une conversation"],
      ["markdown", "Lisible", "En Markdown, groupé par étiquette : à garder ou à envoyer"]
    ] as const) {
      const option = make("label");
      option.title = title;
      const radio = make("input");
      radio.type = "radio";
      radio.name = "gather-format";
      radio.value = value;
      radio.checked = value === format;
      radio.addEventListener("change", () => { format = value; update(); });
      option.append(radio, " " + text);
      formats.append(option);
    }
    settings.append(label, formats);
    titleInput.addEventListener("input", () => update());
  }

  const list = make("ul", "gather-items");
  list.setAttribute("aria-label", options.folio ? "Brins du folio" : "Conversations");
  const boxes: HTMLInputElement[] = [];
  for (const item of options.items) {
    const line = make("li");
    const label = make("label");
    const box = make("input");
    box.type = "checkbox";
    box.checked = true;
    box.value = item.id;
    box.addEventListener("change", () => update());
    boxes.push(box);
    const words = make("span", "gather-words");
    words.append(make("span", "gather-label", item.label), make("span", "gather-detail", item.detail));
    label.append(box, words);
    line.append(label);
    list.append(line);
  }
  const all = make("button", "gather-all", "Tout décocher");
  all.type = "button";
  all.addEventListener("click", () => {
    const check = boxes.every(box => !box.checked);
    for (const box of boxes) box.checked = check;
    update();
  });

  const previewHead = make("p", "gather-preview-head");
  const preview = make("pre", "gather-preview");
  preview.tabIndex = 0;
  preview.setAttribute("aria-label", "Aperçu du texte");
  const feedback = make("p", "gather-status");
  feedback.setAttribute("role", "status");

  const actions = make("div", "editor-actions gather-actions");
  const close = make("button", "", "Fermer");
  const saveButton = make("button", "", "Enregistrer");
  const start = make("button", "", "Nouvelle conversation");
  const copy = make("button", "primary", "Copier");
  const keep = make("button", "", "Garder ce folio");
  for (const button of [close, saveButton, start, keep, copy]) button.type = "button";
  start.title = "Ouvre une nouvelle conversation avec ce texte comme premier message, à compléter avant l’envoi";
  keep.title = "Le garde dans l’onglet « Folios », pour en changer l’ordre, y ajouter du texte et d’autres brins";
  actions.append(close, saveButton, start, ...(options.keep ? [keep] : []), copy);

  let text = "";
  const choice = (): GatherChoice => ({
    ids: boxes.filter(box => box.checked).map(box => box.value),
    title: titleInput?.value.trim() || options.folio?.title || "",
    format
  });
  function update(): void {
    const chosen = choice();
    const count = chosen.ids.length;
    all.textContent = count === 0 ? "Tout cocher" : "Tout décocher";
    text = count ? options.text(chosen) : "";
    preview.textContent = text.length > PREVIEW ? text.slice(0, PREVIEW) + "\n\n[… aperçu coupé : le texte entier est copié ou enregistré]" : text;
    previewHead.textContent = count
      ? `${count} sur ${options.items.length} · ≈ ${estimateTokens(text).toLocaleString("fr-FR")} tokens`
      : "Rien de coché.";
    for (const button of [saveButton, start, keep, copy]) button.disabled = !count;
    feedback.textContent = "";
  }

  const finish = () => {
    dialog.oncancel = null;
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
    dialog.replaceChildren();
  };
  close.addEventListener("click", finish);
  dialog.oncancel = event => { event.preventDefault(); finish(); };
  copy.addEventListener("click", () => {
    copy.disabled = true;
    options.copy(text).then(
      () => { feedback.textContent = "Copié. Collez-le dans une conversation avec une IA."; },
      error => { feedback.textContent = "Copie impossible : " + (error instanceof Error ? error.message : String(error)); }
    ).finally(() => { copy.disabled = !text; });
  });
  saveButton.addEventListener("click", () => {
    options.save(options.fileName(choice()), text);
    feedback.textContent = "Enregistré.";
  });
  keep.addEventListener("click", () => {
    const chosen = choice();
    finish();
    options.keep?.(chosen);
  });
  start.addEventListener("click", () => {
    const draft = text;
    finish();
    options.start(draft);
  });

  const body = make("div", "gather-body");
  const side = make("div", "gather-side");
  side.append(all, list);
  const main = make("div", "gather-main");
  main.append(previewHead, preview);
  body.append(side, main);
  dialog.replaceChildren(heading, intro, ...(options.folio ? [settings] : []), body, feedback, actions);
  dialog.setAttribute("aria-labelledby", heading.id);
  update();
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else dialog.setAttribute("open", "");
  (titleInput ?? copy).focus();
}
