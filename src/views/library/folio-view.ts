import { estimateTokens } from "../export/ai-exporter";
import { keptFolioForAi, keptFolioMarkdown, type FolioEntry, type FolioPart } from "../export/folio-exporter";
import { safeFilename } from "../export/filename";
import { formatDate, plural } from "../../shared/format";
import type { ArchiveSummary } from "../../data/schema";
import { brinItem, collectBrins, filterBrins, type BrinRow } from "./brin-list";
import { createFolio, deleteFolio, editFolio, folioBrin, folioText, listFolios, readFolio, type FolioItem, type SavedFolio } from "../../data/folios";
import { searchTerms } from "../../data/search";

/**
 * The « Folios » tab: the folios kept, and the page of one, where its brins and the text
 * between them are put in order, added, taken out, and the whole given as one text. The page
 * shows each brin as it is now: edited since, it shows the edit; deleted, it says so.
 */

export interface FolioViewHooks {
  /** Every archive's summary: a folio's brins may come from any folder. */
  summaries(): ArchiveSummary[];
  /** Shows the list (""), or a folio's page. */
  show(folioId: string): void;
  openBrin(row: BrinRow): void;
  filterLabel(label: string): void;
  copy(text: string): Promise<void>;
  save(name: string, text: string): void;
  start(text: string): void;
  ask(title: string, text: string, ok: string): Promise<boolean>;
}

export type FolioFormat = "ai" | "markdown";
const FORMAT = "archivist.folio.format";

export function folioEntry(row: BrinRow): FolioEntry {
  return {
    brin: row.brin, title: row.summary.title, provider: row.summary.provider,
    ...(row.messageNumber ? { messageNumber: row.messageNumber } : {})
  };
}

const rowKey = (archiveKey: string, brinId: string) => archiveKey + "\u0000" + brinId;

/** The folio as one text, its brins as they are now; the brins no longer there are left out. */
export function folioTextOf(folio: SavedFolio, rows: Map<string, BrinRow>, format: FolioFormat): string {
  const parts = folio.items.flatMap((item): FolioPart[] => {
    if (item.kind === "text") return [{ kind: "text", markdown: item.markdown }];
    const row = rows.get(rowKey(item.archiveKey, item.brinId));
    return row ? [{ kind: "brin", entry: folioEntry(row) }] : [];
  });
  const kept = { title: folio.title, parts };
  return format === "ai" ? keptFolioForAi(kept) : keptFolioMarkdown(kept);
}

let rendering = 0;

export async function renderFolios(host: HTMLElement, folioId: string, hooks: FolioViewHooks): Promise<void> {
  const current = ++rendering;
  const [folios, brins] = await Promise.all([listFolios(), collectBrins(hooks.summaries())]);
  if (current !== rendering) return;
  const rows = new Map(brins.map(row => [rowKey(row.summary.key, row.brin.id), row]));
  const folio = folioId ? folios.find(each => each.id === folioId) : undefined;
  if (folio) host.replaceChildren(folioPage(folio, rows, brins, hooks));
  else host.replaceChildren(...folioList(folios, rows, hooks, Boolean(folioId)));
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function button(text: string, className = "", title = ""): HTMLButtonElement {
  const element = make("button", className, text);
  element.type = "button";
  if (title) element.title = title;
  return element;
}

function brinCount(folio: SavedFolio): number {
  return folio.items.filter(item => item.kind === "brin").length;
}

function folioList(folios: SavedFolio[], rows: Map<string, BrinRow>, hooks: FolioViewHooks, gone: boolean): HTMLElement[] {
  const head = make("div", "folio-list-head");
  const create = button("+ Nouveau folio", "folio-new", "Un folio vide, où ajouter des brins et du texte");
  create.addEventListener("click", () => void createFolio("Nouveau folio", []).then(folio => hooks.show(folio.id)));
  head.append(create);
  const elements: HTMLElement[] = [head];
  if (gone) elements.push(make("p", "folio-gone", "Ce folio n’existe plus."));
  if (!folios.length) {
    elements.push(make("p", "folios-empty",
      "Aucun folio gardé. Un folio réunit des brins de plusieurs conversations, dans l’ordre que vous choisissez, avec votre texte entre eux. "
      + "Sous l’onglet « Brins », « Composer un folio » puis « Garder ce folio », ou « + Nouveau folio » ici."));
    return elements;
  }
  const list = make("ul", "folio-list");
  for (const folio of folios) {
    const item = make("li", "folio-row");
    item.dataset.folio = folio.id;
    const open = button(folio.title, "folio-open");
    open.addEventListener("click", () => hooks.show(folio.id));
    const count = brinCount(folio);
    const missing = folio.items.filter(each => each.kind === "brin" && !rows.has(rowKey(each.archiveKey, each.brinId))).length;
    const figures = make("p", "folio-figures",
      plural(count, "brin") + (missing ? " dont " + missing + " disparu" + (missing > 1 ? "s" : "") : "") + " · modifié " + formatDate(folio.updatedAt));
    item.append(open, figures);
    list.append(item);
  }
  elements.push(list);
  return elements;
}

function folioPage(folio: SavedFolio, rows: Map<string, BrinRow>, brins: BrinRow[], hooks: FolioViewHooks): HTMLElement {
  const page = make("article", "folio-page");
  page.dataset.folio = folio.id;
  let shown = folio;
  let format: FolioFormat = localStorage.getItem(FORMAT) === "markdown" ? "markdown" : "ai";
  const rerender = () => page.replaceWith(folioPage(shown, rows, brins, hooks));
  const change = async (edit: (draft: SavedFolio) => SavedFolio | undefined, redraw = true) => {
    try {
      shown = await editFolio(shown.id, edit);
      if (redraw) rerender();
      else update();
    } catch (error) {
      feedback.textContent = error instanceof Error ? error.message : String(error);
    }
  };

  const back = button("← Folios", "folio-back");
  back.addEventListener("click", () => hooks.show(""));
  const title = make("input", "folio-title");
  title.value = folio.title;
  title.maxLength = 120;
  title.autocomplete = "off";
  title.setAttribute("aria-label", "Titre du folio");
  const saveTitle = () => {
    if (title.value.trim() === shown.title) return;
    void change(draft => ({ ...draft, title: title.value }), false);
  };
  title.addEventListener("change", saveTitle);
  title.addEventListener("keydown", event => { if (event.key === "Enter") title.blur(); });
  const figures = make("p", "folio-figures");

  const tools = make("div", "folio-tools");
  const formats = make("div", "folio-formats");
  formats.setAttribute("role", "radiogroup");
  formats.setAttribute("aria-label", "Format");
  for (const [value, text] of [["ai", "Pour une IA"], ["markdown", "Lisible"]] as const) {
    const option = make("label");
    const radio = make("input");
    radio.type = "radio";
    radio.name = "folio-format-" + folio.id;
    radio.value = value;
    radio.checked = value === format;
    radio.addEventListener("change", () => { format = value; localStorage.setItem(FORMAT, value); update(); });
    option.append(radio, " " + text);
    formats.append(option);
  }
  const copy = button("Copier", "primary");
  const save = button("Exporter (.md)");
  const start = button("Nouvelle conversation", "", "Ouvre une nouvelle conversation avec ce folio comme premier message, à compléter avant l’envoi");
  const remove = button("Supprimer", "folio-delete");
  tools.append(formats, copy, save, start, remove);
  const feedback = make("p", "folio-status");
  feedback.setAttribute("role", "status");

  const text = () => folioTextOf(shown, rows, format);
  copy.addEventListener("click", () => {
    hooks.copy(text()).then(
      () => { feedback.textContent = "Folio copié. Collez-le dans une conversation avec une IA."; },
      error => { feedback.textContent = "Copie impossible : " + (error instanceof Error ? error.message : String(error)); });
  });
  save.addEventListener("click", () => hooks.save(safeFilename(shown.title, "folio") + (format === "ai" ? ".folio.ia.md" : ".folio.md"), text()));
  start.addEventListener("click", () => hooks.start(text()));
  remove.addEventListener("click", () => void hooks.ask("Supprimer le folio « " + shown.title + " » ?", "Les brins restent dans leurs conversations ; seul le folio disparaît.", "Supprimer")
    .then(async yes => { if (yes) { await deleteFolio(shown.id); hooks.show(""); } }));

  const list = make("ol", "folio-items");
  folio.items.forEach((item, index) => list.append(itemElement(item, index)));
  if (!folio.items.length) list.append(make("li", "folio-empty", "Ce folio est vide : ajoutez des brins ou du texte."));

  function itemElement(item: FolioItem, index: number): HTMLLIElement {
    let element: HTMLLIElement;
    if (item.kind === "text") {
      element = make("li", "folio-item folio-text");
      const field = make("textarea");
      field.value = item.markdown;
      field.rows = Math.min(12, Math.max(2, item.markdown.split("\n").length + 1));
      field.placeholder = "Votre texte : un titre (« ## … »), un contexte, une question…";
      field.setAttribute("aria-label", "Texte du folio");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        const value = field.value;
        const current = shown.items.find(each => each.id === item.id);
        if (current?.kind !== "text" || current.markdown === value) return;
        void change(draft => ({ ...draft, items: draft.items.map(each => each.id === item.id ? { ...each, markdown: value } : each) }), false);
      };
      field.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(flush, 600); });
      field.addEventListener("blur", flush);
      element.append(field);
    } else {
      const row = rows.get(rowKey(item.archiveKey, item.brinId));
      if (row) {
        element = brinItem(row, { open: hooks.openBrin, filter: hooks.filterLabel });
        element.classList.add("folio-item");
      } else {
        element = make("li", "folio-item folio-missing", "Ce brin n’existe plus : supprimé, ou son archive aussi.");
      }
    }
    element.dataset.item = item.id;
    const controls = make("div", "folio-item-controls");
    const up = button("↑", "", "Monter");
    const down = button("↓", "", "Descendre");
    const out = button("Retirer", "", "Retirer du folio (le brin reste dans sa conversation)");
    up.setAttribute("aria-label", "Monter");
    down.setAttribute("aria-label", "Descendre");
    up.disabled = index === 0;
    down.disabled = index === folio.items.length - 1;
    const move = (by: number) => void change(draft => {
      const items = [...draft.items];
      const from = items.findIndex(each => each.id === item.id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= items.length) return undefined;
      [items[from], items[to]] = [items[to]!, items[from]!];
      return { ...draft, items };
    });
    up.addEventListener("click", () => move(-1));
    down.addEventListener("click", () => move(1));
    out.addEventListener("click", () => void change(draft => ({ ...draft, items: draft.items.filter(each => each.id !== item.id) })));
    controls.append(up, down, out);
    element.append(controls);
    return element;
  }

  const adds = make("div", "folio-add");
  const addText = button("+ Texte", "", "Votre texte entre les brins : un titre, un contexte, une question");
  addText.addEventListener("click", () => void change(draft => ({ ...draft, items: [...draft.items, folioText()] })).then(() => {
    document.querySelector<HTMLTextAreaElement>(".folio-page .folio-text:last-of-type textarea")?.focus();
  }));
  const addBrins = button("+ Brins", "", "Ajouter des brins de toutes les conversations");
  adds.append(addText, addBrins);

  // The brins to add: from every folder, those not in the folio yet, found by a search.
  const panel = make("section", "folio-picker");
  panel.hidden = true;
  panel.setAttribute("aria-label", "Ajouter des brins");
  const search = make("input", "folio-picker-search");
  search.type = "search";
  search.placeholder = "Rechercher dans tous les brins";
  search.setAttribute("aria-label", "Rechercher dans tous les brins");
  const choices = make("ul", "folio-picker-list");
  panel.append(search, choices);
  const fill = () => {
    const present = new Set(shown.items.flatMap(item => item.kind === "brin" ? [rowKey(item.archiveKey, item.brinId)] : []));
    const found = filterBrins(brins, "", searchTerms(search.value)).filter(row => !present.has(rowKey(row.summary.key, row.brin.id)));
    choices.replaceChildren(...found.slice(0, 60).map(row => {
      const item = make("li", "folio-choice");
      item.dataset.brin = row.brin.id;
      const words = make("span", "folio-choice-words");
      words.append(make("span", "folio-choice-copy", shorten(row.brin.quote.exact, 160)),
        make("span", "folio-choice-source", row.summary.title + (row.brin.labels?.length ? " · " + row.brin.labels.map(each => "#" + each).join(" ") : "")));
      const add = button("Ajouter");
      add.addEventListener("click", () => void editFolio(shown.id, draft => ({ ...draft, items: [...draft.items, folioBrin(row.summary.key, row.brin.id)] })).then(next => {
        shown = next;
        const fresh = folioPage(shown, rows, brins, hooks);
        page.replaceWith(fresh);
        const picker = fresh.querySelector<HTMLElement>(".folio-picker")!;
        const field = picker.querySelector<HTMLInputElement>("input")!;
        field.value = search.value;
        fresh.querySelector<HTMLButtonElement>(".folio-add button:last-child")!.click();
      }));
      item.append(words, add);
      return item;
    }));
    if (!found.length) choices.append(make("li", "folio-choice-none", brins.length ? "Aucun autre brin à ajouter." : "Aucun brin retenu pour l’instant."));
  };
  search.addEventListener("input", fill);
  addBrins.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    addBrins.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) { fill(); search.focus(); }
  });

  function update(): void {
    const count = brinCount(shown);
    const missing = shown.items.filter(item => item.kind === "brin" && !rows.has(rowKey(item.archiveKey, item.brinId))).length;
    const body = text();
    figures.textContent = plural(count, "brin") + (missing ? " (dont " + missing + " disparu" + (missing > 1 ? "s" : "") + ", laissé" + (missing > 1 ? "s" : "") + " de côté)" : "")
      + " · ≈ " + estimateTokens(body).toLocaleString("fr-FR") + " tokens · modifié " + formatDate(shown.updatedAt);
    for (const each of [copy, save, start]) each.disabled = !shown.items.length;
  }

  page.append(back, title, figures, tools, feedback, list, adds, panel);
  update();
  return page;
}

function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}

/** Keeps a composed folio: its brins in the order shown, each label's section under its heading. */
export async function keepComposed(title: string, sections: { label: string; rows: BrinRow[] }[]): Promise<SavedFolio> {
  const items: FolioItem[] = sections.flatMap(section => [
    folioText("## " + section.label),
    ...section.rows.map(row => folioBrin(row.summary.key, row.brin.id))
  ]);
  return createFolio(title, items);
}

export { readFolio };
