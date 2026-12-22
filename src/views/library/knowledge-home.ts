import { currentStatuses, statusLabels, type Fil } from "../../data/fils";
import type { SavedFolio } from "../../data/folios";
import { formatDate, plural } from "../../shared/format";
import { providerIcon } from "../../shared/provider-icons";
import { providerNames } from "../export/ai-exporter";
import { labelCounts, type BrinRow } from "./brin-list";

/**
 * « Aperçu », the home of the « Connaissances » space: what has been drawn from the conversations
 * shown (the folder and tag chosen), at a glance. The fils under way, the latest brins, the labels
 * most used, the folios kept; each opens where it is worked on.
 */

export interface KnowledgeHome {
  /** The brins of the archives shown, newest first. */
  brins: BrinRow[];
  /** The fils of the folder shown, the last changed first. */
  fils: Fil[];
  folios: SavedFolio[];
  folderNames: Map<string, string>;
  openFil(id: string): void;
  openBrin(row: BrinRow): void;
  showLabel(label: string): void;
  openFolio(id: string): void;
  /** The tab: « brins », « fils », « folios ». */
  showView(view: "brins" | "fils" | "folios"): void;
}

const SHOWN = { fils: 6, brins: 6, labels: 24, folios: 4 };

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}

/** A section: its heading, « Tout voir » to its tab, then its items or what to do to have some. */
function section(name: string, title: string, count: number, more: (() => void) | undefined, body: HTMLElement[], empty: string): HTMLElement {
  const box = make("section", "home-section home-" + name);
  box.setAttribute("aria-label", title);
  const head = make("div", "home-head");
  const heading = make("h3", "", title);
  if (count) heading.append(make("span", "count", String(count)));
  head.append(heading);
  if (more && count) {
    const all = make("button", "home-more", "Tout voir →");
    all.type = "button";
    all.addEventListener("click", more);
    head.append(all);
  }
  box.append(head, ...(body.length ? body : [make("p", "home-empty", empty)]));
  return box;
}

/** A card that opens something: a button, so that the keyboard reaches it. */
function card(className: string, open: () => void, ...parts: (HTMLElement | string)[]): HTMLElement {
  const button = make("button", "home-card " + className);
  button.type = "button";
  button.append(...parts);
  button.addEventListener("click", open);
  return button;
}

export function renderKnowledgeHome(box: HTMLElement, home: KnowledgeHome): void {
  const going = home.fils.filter(fil => currentStatuses.includes(fil.status));
  const labels = labelCounts(home.brins).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr"));

  const figures = make("div", "home-figures");
  for (const [view, count, word, hint] of [
    ["fils", going.length, "fil", "ce que vous tenez pour établi"],
    ["brins", home.brins.length, "brin", "les passages retenus"],
    ["folios", home.folios.length, "folio", "les brins réunis en un texte"]
  ] as const) {
    const tile = card("home-figure", () => home.showView(view), make("strong", "", String(count)), make("span", "", plural(count, word).replace(/^\d+\s/, "")), make("small", "", hint));
    tile.dataset.view = view;
    figures.append(tile);
  }

  const fils = going.slice(0, SHOWN.fils).map(fil => {
    const meta = make("span", "home-meta");
    const status = make("span", "home-status", statusLabels[fil.status]);
    status.dataset.status = fil.status;
    const folder = fil.folderId ? home.folderNames.get(fil.folderId) : "";
    meta.append(status, [plural(fil.sources.length, "brin"), folder, formatDate(fil.updatedAt)].filter(Boolean).join(" · "));
    const item = card("home-fil", () => home.openFil(fil.id), make("span", "home-text", shorten(fil.statement, 180)), meta);
    item.dataset.fil = fil.id;
    return item;
  });

  const brins = home.brins.slice(0, SHOWN.brins).map(row => {
    const source = make("span", "home-meta");
    source.innerHTML = providerIcon(row.summary.provider);
    source.append(" " + shorten(row.summary.title, 70) + " · " + formatDate(row.brin.createdAt));
    const parts: HTMLElement[] = [make("span", "home-quote", "« " + shorten(row.brin.quote.exact, 200) + " »")];
    if (row.brin.note) parts.push(make("span", "home-note", shorten(row.brin.note, 120)));
    parts.push(source);
    if (row.brin.labels?.length) parts.push(make("span", "home-labels", row.brin.labels.map(label => "#" + label).join(" ")));
    const item = card("home-brin", () => home.openBrin(row), ...parts);
    item.dataset.brin = row.brin.id;
    item.title = "Voir dans « " + row.summary.title + " » (" + providerNames[row.summary.provider] + ")";
    return item;
  });

  const chips = labels.slice(0, SHOWN.labels).map(({ name, count }) => {
    const chip = make("button", "label-chip");
    chip.type = "button";
    chip.append(make("span", "", name), make("span", "count", String(count)));
    chip.addEventListener("click", () => home.showLabel(name));
    return chip;
  });
  const cloud = make("div", "home-labels-cloud");
  cloud.append(...chips);

  const folios = [...home.folios].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, SHOWN.folios).map(folio =>
    card("home-folio", () => home.openFolio(folio.id), make("span", "home-text", folio.title || "Folio sans titre"),
      make("span", "home-meta", plural(folio.items.filter(item => item.kind === "brin").length, "brin") + " · " + formatDate(folio.updatedAt))));

  box.replaceChildren(figures, make("div", "home-columns"));
  const [left, right] = [make("div", "home-column"), make("div", "home-column")];
  left.append(
    section("fils", "Fils en cours", going.length, () => home.showView("fils"), fils,
      "Aucun fil en cours. Un fil dit ce que vous tenez pour établi, dans vos mots, appuyé sur des brins : ouvrez un brin et choisissez « En faire un fil », ou « + Nouveau fil » sous l’onglet « Fils »."),
    section("brins", "Derniers brins", home.brins.length, () => home.showView("brins"), brins,
      "Aucun brin ici. Dans la lecture d’une conversation, sélectionnez un passage et choisissez « Retenir ».")
  );
  right.append(
    section("labels", "Étiquettes", labels.length, undefined, chips.length ? [cloud] : [],
      "Aucune étiquette. En retenant un brin, donnez-lui des étiquettes libres (« contrainte, à revoir ») : elles le regroupent ici."),
    section("folios", "Folios", home.folios.length, () => home.showView("folios"), folios,
      "Aucun folio. Sous l’onglet « Brins », « Composer un folio » réunit les brins affichés en un texte.")
  );
  box.querySelector(".home-columns")!.append(left, right);
}
