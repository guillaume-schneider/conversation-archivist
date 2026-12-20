import { renderMarkdown } from "../../shared/markdown-render";
import type { ArchiveSummary } from "../../data/schema";
import { collectBrins, filterBrins, type BrinRow } from "./brin-list";
import { searchTerms } from "../../data/search";
import { providerNames } from "../export/ai-exporter";
import { listArchives } from "../../data/store";

/**
 * « Insérer un brin », next to the relay's field (« Répondre », « Nouvelle conversation »):
 * the brins of the folder in use, or of every archive, searched as they are typed for, each
 * shown with its copy, note and source. The one chosen goes into the draft where the cursor
 * is, as a quote with its note and source; the person still sends it.
 */

const providers = providerNames;
const SHOWN = 60;

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { dateStyle: "medium" });
}

/** The brin as it goes into a message: its copy quoted, its note, where it comes from. */
export function brinAsText({ summary, brin }: Pick<BrinRow, "summary" | "brin">): string {
  const quote = brin.markdown.trim().split("\n").map(line => line.trim() ? "> " + line : ">").join("\n");
  const lines = [quote];
  if (brin.note) lines.push("Note : " + brin.note);
  lines.push("(Source : « " + summary.title + " », " + providers[summary.provider] + ", " + day(brin.createdAt) + ")");
  return lines.join("\n");
}

/** Puts `text` in the field where the cursor is (in place of a selection), as a paragraph of its own. */
export function insertInDraft(field: HTMLTextAreaElement, text: string): void {
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  const before = field.value.slice(0, start);
  const after = field.value.slice(end);
  const lead = !before.trim() ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  // A blank line after it: the person goes on writing below.
  const trail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  field.setRangeText(lead + text + trail, start, end, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
}

export interface PickerPlace {
  /** The folder in use (the archive's, or the one chosen for a new conversation); "" for none. */
  folder(): string;
  folderName(id: string): string | undefined;
}

/**
 * Wires the button and its panel. `field` receives the brin; `place` says which folder to
 * look in first. Returns `refresh`, which shows the button only once some archive has brins.
 */
export function setUpPicker(button: HTMLButtonElement, panel: HTMLElement, field: HTMLTextAreaElement, place: PickerPlace): { refresh(): Promise<void>; close(): void } {
  let everywhere = false;
  let rows: BrinRow[] = [];
  let render = 0;

  const close = (focusButton = false) => {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (focusButton) button.focus();
  };

  const search = document.createElement("input");
  search.type = "search";
  search.className = "brin-search";
  search.placeholder = "Chercher un brin…";
  search.setAttribute("aria-label", "Chercher un brin");
  search.autocomplete = "off";
  const scope = document.createElement("button");
  scope.type = "button";
  scope.className = "brin-scope";
  const list = document.createElement("div");
  list.className = "brin-choices";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Brins");
  const head = document.createElement("div");
  head.className = "brin-picker-head";
  head.append(search, scope);
  panel.replaceChildren(head, list);

  const choose = (row: BrinRow) => {
    close();
    insertInDraft(field, brinAsText(row));
  };

  const show = () => {
    const folder = place.folder();
    const name = folder && folder !== "none" ? place.folderName(folder) : undefined;
    scope.hidden = !name;
    scope.textContent = everywhere ? "Tous les dossiers" : "« " + name + " »";
    scope.title = everywhere ? "Ne chercher que dans « " + name + " »" : "Chercher dans tous les dossiers";
    scope.setAttribute("aria-pressed", String(!everywhere));
    const found = filterBrins(rows, "", searchTerms(search.value));
    list.replaceChildren(...found.slice(0, SHOWN).map(row => choice(row, () => choose(row))));
    if (!found.length) {
      const empty = document.createElement("p");
      empty.className = "brin-none";
      empty.textContent = rows.length ? "Aucun brin ne contient « " + search.value.trim() + " »."
        : name && !everywhere ? "Aucun brin dans « " + name + " »." : "Aucun brin pour l’instant. Dans la lecture d’une conversation, sélectionnez un passage et choisissez « Retenir ».";
      list.append(empty);
    }
  };

  const load = async () => {
    const current = ++render;
    const folder = place.folder();
    const summaries = await listArchives();
    const inScope = (summary: ArchiveSummary) => everywhere || !folder || folder === "none"
      ? true : summary.folderId === folder;
    const found = await collectBrins(summaries.filter(inScope));
    if (current !== render) return;
    rows = found;
    show();
  };

  const open = async () => {
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    search.value = "";
    everywhere = false;
    list.replaceChildren();
    await load();
    search.focus();
  };

  button.addEventListener("click", () => {
    if (panel.hidden) void open();
    else close(true);
  });
  scope.addEventListener("click", () => {
    everywhere = !everywhere;
    void load();
  });
  search.addEventListener("input", show);
  search.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      list.querySelector<HTMLElement>(".brin-choice")?.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      list.querySelector<HTMLElement>(".brin-choice")?.click();
    }
  });
  list.addEventListener("keydown", event => {
    const choices = [...list.querySelectorAll<HTMLElement>(".brin-choice")];
    const at = choices.indexOf(event.target as HTMLElement);
    if (at === -1) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = at + (event.key === "ArrowDown" ? 1 : -1);
      (next < 0 ? search : choices[Math.min(next, choices.length - 1)])!.focus();
    }
  });
  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  });
  document.addEventListener("pointerdown", event => {
    const path = event.composedPath();
    if (!panel.hidden && !path.includes(panel) && !path.includes(button)) close();
  });

  return {
    async refresh() {
      const summaries = await listArchives().catch(() => []);
      button.hidden = !summaries.some(summary => summary.brinCount);
      if (button.hidden) close();
    },
    close: () => close()
  };
}

function choice(row: BrinRow, choose: () => void): HTMLButtonElement {
  const { summary, brin } = row;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "brin-choice";
  button.setAttribute("role", "option");
  const copy = document.createElement("div");
  copy.className = "brin-copy";
  copy.append(renderMarkdown(brin.markdown));
  // A link inside a button would leave the page instead of choosing the brin: its words only.
  copy.querySelectorAll("a").forEach(link => link.replaceWith(...link.childNodes));
  button.append(copy);
  if (brin.note) {
    const note = document.createElement("span");
    note.className = "brin-note";
    note.textContent = brin.note;
    button.append(note);
  }
  const source = document.createElement("span");
  source.className = "brin-source";
  source.textContent = [providers[summary.provider] + " · " + summary.title, ...(brin.labels ?? []).map(label => "#" + label)].join("  ");
  button.append(source);
  button.addEventListener("click", choose);
  return button;
}
