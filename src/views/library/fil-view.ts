import { contextForAi, contextMarkdown, type ContextFil } from "../export/fil-exporter";
import { filsMarkdown, parseFilMarkdown, type FilFromMarkdown } from "../export/fils-markdown";
import { textEntry, writeStoredZip } from "../export/zip-exporter";
import { MemoryFolder } from "../../sync/memory-folder";
import type { FolderHandle } from "../../sync/folder";
import { safeFilename } from "../export/filename";
import type { ArchiveSummary } from "../../data/schema";
import { collectBrins, filterBrins, type BrinRow } from "./brin-list";
import {
  attachSource, contextStatuses, createFil, currentStatuses, deleteFil, detachSource, editFil, filStatuses, importFils, isStatus, listFils, newVersion,
  relate, relationKinds, relationLabels, relationsTo, reviewLabels, reviewReasons, statusLabels, unrelate,
  type Fil, type FilSource, type FilStatus, type RelationKind, type ReviewReason
} from "../../data/fils";
import { openGather } from "./gather-dialog";
import { searchTerms } from "../../data/search";

/**
 * The « Fils » tab: the fils of the folder shown, filtered by status and by the page's search,
 * each changed in place (statement, status, labels, sources, relations), the queue « À revoir »
 * (the fils whose evidence or standing moved), and the folder's context, the fils it holds as
 * established or to check, given as one text.
 */

/** The filter chosen: a status, "" for the fils under way, "review" for those to review. */
export type FilFilter = FilStatus | "" | "review";

export function isFilFilter(value: unknown): value is FilFilter {
  return value === "" || value === "review" || isStatus(value);
}

export interface FilViewHooks {
  /** Every archive's summary: a fil's brins may come from any conversation. */
  summaries(): ArchiveSummary[];
  /** The folder shown: "" for all, "none" for the unfiled, else its id. */
  folder: string;
  /** The folder's name, for the context's title: "" for all. */
  folderName: string;
  folderNames: Map<string, string>;
  query: string;
  /** The filter chosen: "" for those under way. */
  status: FilFilter;
  /** The fil to bring into view, from a link. */
  focus: string;
  chooseStatus(status: FilFilter): void;
  /** Shows a fil, in its folder, whatever its status. */
  openFil(id: string): void;
  refresh(): void;
  openBrin(row: BrinRow): void;
  dialog: HTMLDialogElement;
  copy(text: string): Promise<void>;
  save(name: string, text: string): void;
  start(text: string): void;
  ask(title: string, text: string, ok: string): Promise<boolean>;
}

export const rowKey = (source: FilSource) => source.archiveKey + "\u0000" + source.brinId;

/** Whether a fil belongs to the folder shown ("" for all, "none" for the unfiled). */
export function inFolder(fil: Fil, folder: string): boolean {
  return !folder || (folder === "none" ? !fil.folderId : fil.folderId === folder);
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr");
}

/** The fils found by the search: in their statement, labels (« #label ») and sources' passages. */
export function searchFils(fils: Fil[], rows: Map<string, BrinRow>, terms: string[]): Fil[] {
  if (!terms.length) return fils;
  return fils.filter(fil => {
    const text = fold([
      fil.statement, ...(fil.labels ?? []).map(label => label + " #" + label),
      ...fil.sources.flatMap(source => { const row = rows.get(rowKey(source)); return row ? [row.brin.quote.exact, row.brin.note ?? ""] : []; })
    ].join("\n"));
    return terms.every(term => text.includes(fold(term)));
  });
}

let rendering = 0;
/** What the last import did, said once on the next drawing. */
let notice = "";

export async function renderFils(host: HTMLElement, hooks: FilViewHooks): Promise<void> {
  const current = ++rendering;
  const [all, brins] = await Promise.all([listFils(), collectBrins(hooks.summaries())]);
  if (current !== rendering) return;
  const rows = new Map(brins.map(row => [rowKey({ archiveKey: row.summary.key, brinId: row.brin.id }), row]));
  const here = all.filter(fil => inFolder(fil, hooks.folder));
  const found = searchFils(here, rows, searchTerms(hooks.query));
  const sourceState = (source: FilSource) => {
    const row = rows.get(rowKey(source));
    return !row ? "missing" : row.place === "changed" || row.place === "missing" ? "changed" : "found";
  };
  const reasons = new Map(all.map(fil => [fil.id, reviewReasons(fil, all, sourceState)]));
  const toReview = (fil: Fil) => (reasons.get(fil.id) ?? []).length > 0;
  const shown = found.filter(fil => hooks.status === "review" ? toReview(fil) : hooks.status ? fil.status === hooks.status : currentStatuses.includes(fil.status));
  const view: FilContext = { all, rows, brins, reasons, hooks };

  const head = make("div", "fil-head");
  const create = button("+ Nouveau fil", "fil-new", "Écrire ce que vous tenez pour établi, puis y rattacher des brins");
  const context = button("Contexte du dossier", "fil-context",
    "Les fils validés et à vérifier en un seul texte, avec leurs sources : à copier, enregistrer ou donner à une nouvelle conversation");
  const inContext = here.filter(fil => contextStatuses.includes(fil.status));
  context.hidden = inContext.length === 0;
  context.addEventListener("click", () => openContext(inContext, rows, hooks));
  const exported = button("Exporter (Markdown)", "fil-export",
    "Un fichier Markdown par fil, dans un ZIP : l’énoncé, ses sources citées, ses relations en liens [[…]]. Pour Obsidian, Logseq ou un autre éditeur");
  exported.hidden = here.length === 0;
  exported.addEventListener("click", () => exportFils(here, all, rows, hooks));
  const importing = button("Importer…", "fil-import",
    "Reprendre des fils exportés en Markdown (fichiers .md ou leur ZIP), changés dans un éditeur peut-être : leur énoncé, leur statut et leurs étiquettes");
  const picker = make("input");
  picker.type = "file";
  picker.accept = ".md,.zip,text/markdown,application/zip";
  picker.multiple = true;
  picker.hidden = true;
  picker.className = "fil-import-file";
  importing.addEventListener("click", () => picker.click());
  picker.addEventListener("change", () => {
    const files = [...picker.files ?? []];
    picker.value = "";
    if (files.length) void importFromFiles(files).then(said => { notice = said; hooks.refresh(); }, problem => { notice = "Import impossible : " + (problem instanceof Error ? problem.message : String(problem)); hooks.refresh(); });
  });
  head.append(create, context, exported, importing, picker);
  const said = make("p", "fil-notice", notice);
  said.setAttribute("role", "status");
  said.hidden = !notice;
  notice = "";

  const chips = make("div", "fil-status-filter");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Filtrer par statut");
  const choices: [FilFilter, string, number][] = [
    ["", "En cours", found.filter(fil => currentStatuses.includes(fil.status)).length],
    ["review", "À revoir", found.filter(toReview).length],
    ...filStatuses.map(status => [status, statusLabels[status], found.filter(fil => fil.status === status).length] as [FilStatus, string, number])
  ];
  for (const [status, label, count] of choices) {
    if (status && !count && hooks.status !== status) continue;
    const chip = button("", status === "review" ? "label-chip fil-review-chip" : "label-chip");
    chip.append(label, make("span", "count", String(count)));
    chip.setAttribute("aria-pressed", String(hooks.status === status));
    chip.addEventListener("click", () => hooks.chooseStatus(status));
    chips.append(chip);
  }

  const form = newFilForm(hooks);
  create.addEventListener("click", () => { form.hidden = false; form.querySelector("textarea")!.focus(); });

  const list = make("ul", "fil-list");
  list.append(...shown.map(fil => filCard(fil, view)));
  const empty = make("p", "fils-empty");
  empty.hidden = shown.length > 0;
  empty.textContent = here.length === 0
    ? "Aucun fil ici. Un fil dit ce que vous tenez pour établi, dans vos mots, avec les brins qui l’appuient. Dans la lecture d’une conversation, ouvrez un brin et choisissez « En faire un fil », ou « + Nouveau fil »."
    : hooks.query.trim() ? "Aucun fil ne contient « " + hooks.query.trim() + " »."
    : hooks.status === "review" ? "Rien à revoir : les brins des fils sont en place, et aucun ne contredit un fil validé."
    : "Aucun fil « " + (hooks.status ? statusLabels[hooks.status] : "en cours") + " » ici.";
  host.replaceChildren(head, said, chips, form, empty, list);

  if (hooks.focus) {
    const card = list.querySelector<HTMLElement>(`[data-fil="${CSS.escape(hooks.focus)}"]`);
    card?.scrollIntoView?.({ block: "center" });
    card?.classList.add("flash");
  }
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

function failure(element: HTMLElement, error: unknown): void {
  element.textContent = error instanceof Error ? error.message : String(error);
  element.hidden = false;
}

function newFilForm(hooks: FilViewHooks): HTMLElement {
  const form = make("div", "fil-form");
  form.hidden = true;
  const field = make("textarea");
  field.rows = 3;
  field.placeholder = "Ce que vous tenez pour établi : « On héberge sur l’offre gratuite de A, 100 Go suffisent »";
  field.setAttribute("aria-label", "Énoncé du nouveau fil");
  const error = make("p", "fil-error");
  error.hidden = true;
  const actions = make("div", "fil-actions");
  const cancel = button("Annuler");
  const save = button("Créer le fil", "primary");
  actions.append(cancel, save);
  form.append(field, error, actions);
  cancel.addEventListener("click", () => { field.value = ""; form.hidden = true; });
  const create = () => {
    const folderId = hooks.folder && hooks.folder !== "none" ? hooks.folder : undefined;
    createFil({ statement: field.value, folderId }).then(() => hooks.refresh(), problem => failure(error, problem));
  };
  save.addEventListener("click", create);
  field.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); create(); }
  });
  return form;
}

/** What a card needs of the view: every fil (relations cross folders), the brins, the reasons to review. */
interface FilContext {
  all: Fil[];
  rows: Map<string, BrinRow>;
  brins: BrinRow[];
  reasons: Map<string, ReviewReason[]>;
  hooks: FilViewHooks;
}

function filCard(fil: Fil, view: FilContext): HTMLLIElement {
  const { rows, brins, hooks } = view;
  const card = make("li", "fil-card");
  card.dataset.fil = fil.id;
  card.dataset.status = fil.status;
  let shown = fil;
  const error = make("p", "fil-error");
  error.hidden = true;
  const change = (edit: (draft: Fil) => Fil | undefined, refresh = false) => editFil(shown.id, edit).then(next => {
    shown = next;
    error.hidden = true;
    if (refresh) hooks.refresh();
  }, problem => failure(error, problem));

  const statement = make("textarea", "fil-statement");
  statement.value = fil.statement;
  statement.rows = Math.min(8, Math.max(2, Math.ceil(fil.statement.length / 90) + fil.statement.split("\n").length - 1));
  statement.setAttribute("aria-label", "Énoncé du fil");
  const saveStatement = () => {
    if (statement.value.trim() === shown.statement) return;
    void change(draft => ({ ...draft, statement: statement.value }));
  };
  statement.addEventListener("change", saveStatement);
  statement.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); saveStatement(); }
  });

  const meta = make("div", "fil-meta");
  const status = make("select", "fil-status");
  status.setAttribute("aria-label", "Statut");
  for (const value of filStatuses) status.append(Object.assign(make("option", "", statusLabels[value]), { value }));
  status.value = fil.status;
  status.addEventListener("change", () => {
    const value = status.value;
    if (isStatus(value)) void change(draft => ({ ...draft, status: value }), true);
  });
  const labels = make("input", "fil-labels");
  labels.value = (fil.labels ?? []).join(", ");
  labels.placeholder = "Étiquettes : décision, contrainte…";
  labels.autocomplete = "off";
  labels.setAttribute("aria-label", "Étiquettes, séparées par des virgules");
  labels.addEventListener("change", () => void change(draft => ({ ...draft, labels: labels.value.split(/[,;]/) })));
  meta.append(status, labels);
  if (!hooks.folder) meta.append(make("span", "fil-folder", fil.folderId ? hooks.folderNames.get(fil.folderId) ?? "Dossier supprimé" : "Sans dossier"));

  const sources = make("ul", "fil-sources");
  sources.setAttribute("aria-label", "Sources");
  for (const source of fil.sources) {
    const row = rows.get(rowKey(source));
    const item = make("li", row ? "fil-source" : "fil-source missing");
    if (row) {
      item.dataset.brin = row.brin.id;
      const words = make("span", "fil-source-words");
      words.append(make("span", "fil-source-quote", "« " + shorten(row.brin.quote.exact, 220) + " »"),
        make("span", "fil-source-origin", row.summary.title + (row.messageNumber ? " · message " + row.messageNumber : "")
          + (row.place === "changed" || row.place === "missing" ? " · le passage a changé depuis" : "")));
      const go = button("Voir", "", "Voir ce passage dans « " + row.summary.title + " »");
      go.addEventListener("click", () => hooks.openBrin(row));
      item.append(words, go);
    } else {
      item.append(make("span", "fil-source-words", "Ce brin n’existe plus : supprimé, ou son archive aussi."));
    }
    const off = button("Détacher", "", "Ce brin n’appuie plus ce fil (il reste dans sa conversation)");
    off.addEventListener("click", () => void detachSource(shown.id, source).then(() => hooks.refresh(), problem => failure(error, problem)));
    item.append(off);
    sources.append(item);
  }
  const unsourced = make("p", "fil-unsourced", "Sans source : d’où le tenez-vous ? Rattachez-y un brin.");
  unsourced.hidden = fil.sources.length > 0;

  const reasons = view.reasons.get(fil.id) ?? [];
  const review = make("p", "fil-review", "À revoir : " + reasons.map(reason => reviewLabels[reason]).join(" ; ") + ".");
  review.hidden = reasons.length === 0;

  const relations = relationList(fil, view, error);
  const relating = relationForm(fil, view, error);

  const actions = make("div", "fil-actions");
  const add = button("+ Brin", "", "Rattacher un brin qui appuie ce fil");
  const link = button("+ Relation", "fil-relate", "Dire que ce fil remplace, contredit, précise un autre fil, en dépend ou y répond");
  const version = button("Nouvelle version", "fil-version", "Un nouveau fil, avec les mêmes sources, qui remplace celui-ci : il sort du contexte");
  const remove = button("Supprimer", "fil-delete");
  actions.append(add, link, version, remove);
  link.addEventListener("click", () => {
    relating.hidden = !relating.hidden;
    link.setAttribute("aria-expanded", String(!relating.hidden));
    if (!relating.hidden) { relating.dispatchEvent(new Event("open")); relating.querySelector("input")!.focus(); }
  });
  version.addEventListener("click", () => void newVersion(shown.id).then(next => hooks.openFil(next.id), problem => failure(error, problem)));
  remove.addEventListener("click", () => void hooks.ask("Supprimer ce fil ?", "« " + shorten(shown.statement, 120) + " » · ses brins restent dans leurs conversations.", "Supprimer")
    .then(async yes => { if (yes) { await deleteFil(shown.id); hooks.refresh(); } }));

  const picker = make("div", "fil-picker");
  picker.hidden = true;
  const search = make("input");
  search.type = "search";
  search.placeholder = "Rechercher dans tous les brins";
  search.setAttribute("aria-label", "Rechercher un brin à rattacher");
  const choices = make("ul", "fil-picker-list");
  picker.append(search, choices);
  const fill = () => {
    const present = new Set(shown.sources.map(rowKey));
    const found = filterBrins(brins, "", searchTerms(search.value)).filter(row => !present.has(rowKey({ archiveKey: row.summary.key, brinId: row.brin.id })));
    // Those of the fil's folder first: they are the likeliest.
    const near = (row: BrinRow) => (row.summary.folderId ?? "") === (shown.folderId ?? "") ? 0 : 1;
    found.sort((a, b) => near(a) - near(b));
    choices.replaceChildren(...found.slice(0, 40).map(row => {
      const item = make("li", "fil-choice");
      item.dataset.brin = row.brin.id;
      const words = make("span", "fil-source-words");
      words.append(make("span", "fil-source-quote", shorten(row.brin.quote.exact, 160)), make("span", "fil-source-origin", row.summary.title));
      const take = button("Rattacher");
      take.addEventListener("click", () => void attachSource(shown.id, { archiveKey: row.summary.key, brinId: row.brin.id })
        .then(() => hooks.refresh(), problem => failure(error, problem)));
      item.append(words, take);
      return item;
    }));
    if (!found.length) choices.append(make("li", "fil-choice-none", brins.length ? "Aucun autre brin." : "Aucun brin retenu pour l’instant."));
  };
  search.addEventListener("input", fill);
  add.addEventListener("click", () => {
    picker.hidden = !picker.hidden;
    add.setAttribute("aria-expanded", String(!picker.hidden));
    if (!picker.hidden) { fill(); search.focus(); }
  });

  card.append(statement, meta, review, sources, unsourced, relations, error, actions, picker, relating);
  return card;
}

/** A fil's relations: those it starts, which it can take away, and those toward it, read the other way. */
function relationList(fil: Fil, view: FilContext, error: HTMLElement): HTMLElement {
  const list = make("ul", "fil-relations");
  list.setAttribute("aria-label", "Relations");
  const byId = new Map(view.all.map(each => [each.id, each]));
  const item = (kind: RelationKind, way: "from" | "to", other: Fil | undefined, otherId: string) => {
    const row = make("li", "fil-relation");
    row.dataset.kind = kind;
    row.dataset.way = way;
    row.append(make("span", "fil-relation-kind", relationLabels[kind][way]));
    if (other) {
      const open = button("« " + shorten(other.statement, 140) + " »", "fil-relation-open", "Voir ce fil");
      open.addEventListener("click", () => view.hooks.openFil(other.id));
      row.append(open, make("span", "fil-relation-status", statusLabels[other.status]));
    } else {
      row.append(make("span", "fil-relation-gone", "un fil supprimé"));
    }
    if (way === "from") {
      const off = button("Retirer", "fil-relation-off", kind === "replaces" ? "Ce fil ne remplace plus l’autre, qui revient « À vérifier »" : "Retirer cette relation");
      off.addEventListener("click", () => void unrelate(fil.id, kind, otherId).then(() => view.hooks.refresh(), problem => failure(error, problem)));
      row.append(off);
    }
    return row;
  };
  for (const relation of fil.relations ?? []) list.append(item(relation.kind, "from", byId.get(relation.filId), relation.filId));
  for (const { kind, fil: other } of relationsTo(view.all, fil.id)) list.append(item(kind, "to", other, other.id));
  list.hidden = list.childElementCount === 0;
  return list;
}

/** « + Relation »: a kind, then a fil to relate to, those of the same folder first. */
function relationForm(fil: Fil, view: FilContext, error: HTMLElement): HTMLElement {
  const form = make("div", "fil-relation-form");
  form.hidden = true;
  const kind = make("select", "fil-relation-select");
  kind.setAttribute("aria-label", "Relation");
  for (const value of relationKinds) kind.append(Object.assign(make("option", "", relationLabels[value].from), { value }));
  const search = make("input");
  search.type = "search";
  search.placeholder = "Rechercher le fil";
  search.setAttribute("aria-label", "Rechercher le fil à relier");
  const choices = make("ul", "fil-picker-list");
  const fill = () => {
    const terms = searchTerms(search.value).map(fold);
    const already = new Set((fil.relations ?? []).filter(each => each.kind === kind.value).map(each => each.filId));
    const near = (other: Fil) => (other.folderId ?? "") === (fil.folderId ?? "") ? 0 : 1;
    const found = view.all
      .filter(other => other.id !== fil.id && !already.has(other.id) && terms.every(term => fold(other.statement).includes(term)))
      .sort((a, b) => near(a) - near(b));
    choices.replaceChildren(...found.slice(0, 40).map(other => {
      const choice = make("li", "fil-choice");
      choice.dataset.fil = other.id;
      const words = make("span", "fil-source-words");
      words.append(make("span", "fil-source-quote", shorten(other.statement, 160)),
        make("span", "fil-source-origin", statusLabels[other.status] + (near(other) ? " · " + (other.folderId ? view.hooks.folderNames.get(other.folderId) ?? "Dossier supprimé" : "Sans dossier") : "")));
      const take = button("Relier");
      take.addEventListener("click", () => void relate(fil.id, kind.value as RelationKind, other.id).then(() => view.hooks.refresh(), problem => failure(error, problem)));
      choice.append(words, take);
      return choice;
    }));
    if (!found.length) choices.append(make("li", "fil-choice-none", view.all.length > 1 ? "Aucun autre fil." : "Aucun autre fil pour l’instant."));
  };
  search.addEventListener("input", fill);
  kind.addEventListener("change", fill);
  const head = make("div", "fil-relation-head");
  head.append(make("span", "", "Ce fil"), kind, search);
  form.append(head, choices);
  form.addEventListener("open", fill);
  return form;
}

function openContext(fils: Fil[], rows: Map<string, BrinRow>, hooks: FilViewHooks): void {
  const byId = new Map(fils.map(fil => [fil.id, fil]));
  const contextFil = (fil: Fil, chosen: Set<string>): ContextFil => ({
    statement: fil.statement,
    status: fil.status === "to-check" ? "to-check" : "validated",
    ...(fil.labels?.length ? { labels: fil.labels } : {}),
    sources: fil.sources.flatMap(source => {
      const row = rows.get(rowKey(source));
      return row ? [{ quote: row.brin.quote.exact, title: row.summary.title, provider: row.summary.provider, ...(row.messageNumber ? { messageNumber: row.messageNumber } : {}) }] : [];
    }),
    // Its relations to the other fils given: what it refines, depends on, answers or contradicts.
    relations: (fil.relations ?? []).flatMap(relation => {
      const other = byId.get(relation.filId);
      return other && chosen.has(other.id) && relation.kind !== "replaces" ? [{ kind: relation.kind, statement: other.statement }] : [];
    })
  });
  const ordered = [...fils.filter(fil => fil.status === "validated"), ...fils.filter(fil => fil.status === "to-check")];
  const title = "Contexte · " + (hooks.folderName || (hooks.folder === "none" ? "Sans dossier" : "Toutes les archives"));
  openGather(hooks.dialog, {
    heading: "Contexte du dossier",
    intro: "Les fils validés et à vérifier, avec les passages qui les appuient : ce qu’une IA doit savoir de ce projet. Décochez ceux à laisser de côté.",
    items: ordered.map(fil => ({
      id: fil.id,
      label: shorten(fil.statement, 160),
      detail: statusLabels[fil.status] + " · " + (fil.sources.length ? fil.sources.length + (fil.sources.length > 1 ? " sources" : " source") : "sans source")
    })),
    folio: { title },
    text: choice => {
      const chosen = new Set(choice.ids);
      const context = { title: choice.title, fils: choice.ids.map(id => contextFil(byId.get(id)!, chosen)) };
      return choice.format === "ai" ? contextForAi(context) : contextMarkdown(context);
    },
    fileName: choice => safeFilename(choice.title, "contexte") + (choice.format === "ai" ? ".ia.md" : ".md"),
    copy: hooks.copy,
    save: hooks.save,
    start: hooks.start
  });
}

/** The fils shown, all statuses, as a ZIP of Markdown files. */
function exportFils(fils: Fil[], all: Fil[], rows: Map<string, BrinRow>, hooks: FilViewHooks): void {
  const title = "Fils · " + (hooks.folderName || (hooks.folder === "none" ? "Sans dossier" : "Toutes les archives"));
  const root = safeFilename(title, "fils");
  const files = filsMarkdown({
    fils, all, title,
    folderName: id => id ? hooks.folderNames.get(id) ?? "Dossier supprimé" : "Sans dossier",
    passage: source => {
      const row = rows.get(rowKey(source));
      return row ? {
        quote: row.brin.quote.exact, title: row.summary.title, provider: row.summary.provider, url: row.summary.url,
        ...(row.messageNumber ? { messageNumber: row.messageNumber } : {})
      } : undefined;
    }
  });
  const zip = writeStoredZip(files.map(file => textEntry(root + "/" + file.name, file.text)));
  const url = URL.createObjectURL(new Blob([zip.slice().buffer], { type: "application/zip" }));
  const anchor = make("a");
  anchor.href = url;
  anchor.download = root + ".zip";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Reads fils back from .md files, or from the ZIP of an export, and says what changed. */
async function importFromFiles(files: File[]): Promise<string> {
  const found: FilFromMarkdown[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      for (const text of await markdownIn(await MemoryFolder.fromZip(new Uint8Array(await file.arrayBuffer()), file.name))) {
        const fil = parseFilMarkdown(text);
        if (fil) found.push(fil);
      }
    } else {
      const fil = parseFilMarkdown(await file.text());
      if (fil) found.push(fil);
    }
  }
  if (!found.length) return "Aucun fil dans ces fichiers : seuls ceux exportés par « Exporter (Markdown) » se reprennent.";
  const report = await importFils(found);
  const parts = [
    report.changed ? report.changed + (report.changed > 1 ? " fils changés" : " fil changé") : "",
    report.created ? report.created + (report.created > 1 ? " fils ajoutés" : " fil ajouté") : "",
    report.same ? report.same + (report.same > 1 ? " inchangés" : " inchangé") : "",
    report.skipped ? report.skipped + (report.skipped > 1 ? " laissés : supprimés ici ou sans énoncé" : " laissé : supprimé ici ou sans énoncé") : ""
  ].filter(Boolean);
  return "Import : " + parts.join(", ") + ".";
}

/** The texts of the .md files of a folder, its subfolders included. */
async function markdownIn(dir: FolderHandle): Promise<string[]> {
  const texts: string[] = [];
  for await (const entry of dir.values()) {
    if (entry.kind === "directory") texts.push(...await markdownIn(entry as FolderHandle));
    else if (/\.md$/i.test(entry.name)) texts.push(await (await (entry as FileSystemFileHandle).getFile()).text());
  }
  return texts;
}

function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}
