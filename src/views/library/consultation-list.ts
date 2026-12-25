import type { ArchiveSummary } from "../../data/schema";
import { providerIcon } from "../../shared/provider-icons";
import { sourceKeys, sites, type Consultation, type Site } from "./consultations";

export interface Group {
  consultation: Consultation;
  title: string;
  provider: string;
  sources: ArchiveSummary[];
  participants: Site[];
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * A projection only. File operations, brin references and exports still use the real keys.
 * `place` says whether a consultation is shown by its own folder or tags (true, false), or as its
 * conversations are (undefined); one shown by its own has all its conversations, from `everything`.
 */
export function libraryItems(archives: ArchiveSummary[], consultations: Consultation[], includeUnfiled: boolean,
  place: (consultation: Consultation) => boolean | undefined = () => undefined, everything: ArchiveSummary[] = archives) {
  const shown = new Map(archives.map(a => [a.key, a]));
  const all = new Map(everything.map(a => [a.key, a]));
  const grouped = new Set<string>();
  const items: (ArchiveSummary | Group)[] = [];
  for (const consultation of consultations) {
    const first = consultation.turns[0];
    if (!first) continue;
    const placed = place(consultation);
    if (placed === false) continue;
    const sources = placed ? all : shown;
    const turns = consultation.turns.flatMap(t => [t, ...(t.analysis ?? [])]);
    const keys = sourceKeys(consultation);
    const members: ArchiveSummary[] = [];
    for (const key of keys) {
      const member = sources.get(key);
      if (member) {
        if (shown.has(key)) grouped.add(key);
        members.push(member);
      }
    }
    if (!members.length && !includeUnfiled && !placed) continue;
    items.push({
      consultation, title: consultation.title || first.question.slice(0, 110), provider: "Consultation",
      participants: [...new Set(consultation.turns.flatMap(t => t.answers.flatMap(a => a.site ? [a.site] : [])))],
      sources: members, sizeBytes: members.reduce((sum, a) => sum + a.sizeBytes, 0),
      createdAt: first.createdAt,
      updatedAt: [consultation.updatedAt ?? "", ...turns.map(t => t.createdAt), ...members.map(a => a.updatedAt)].sort().at(-1)!
    });
  }
  return items.concat(archives.filter(a => !grouped.has(a.key)));
}

export function groupMatches(group: Group, terms: string[]) {
  if (!terms.length) return true;
  const turns = group.consultation.turns.flatMap(t => [t, ...(t.analysis ?? [])]);
  const text = [group.title, ...(group.consultation.tags ?? []), ...(group.consultation.decisions ?? []), ...group.participants.map(site => sites[site]),
    ...turns.flatMap(t => [t.question, ...t.answers.map(a => a.markdown)])].join(" ")
    .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return terms.every(term => text.includes(term));
}

/** A row opens where it is clicked, outside its buttons, links, fields, tags and the rows inside it;
 *  in selection, it is ticked instead. Its title stays the button a keyboard opens it with. */
export function openOnRow(item: HTMLElement, open: () => void): void {
  item.addEventListener("click", event => {
    const control = (event.target as Element).closest("button, a, input, select, label, summary, details, textarea, .tags, .excerpts, .source-rows, [contenteditable]");
    if (control && item.contains(control)) return;
    if (getSelection()?.toString()) return;
    if (item.closest("#archives.selecting")) { item.querySelector<HTMLInputElement>(":scope > .pick input")?.click(); return; }
    open();
  });
}

export function consultationRow(group: Group, open: () => void, sourceRow: (a: ArchiveSummary) => HTMLElement,
  date: string, expanded: boolean) {
  const item = document.createElement("li");
  item.className = "archive consultation-row";
  item.dataset.consultation = group.consultation.id;
  item.innerHTML = `<div class="archive-main"><h2><button class="title" type="button"></button><button class="rename" type="button" aria-label="Renommer" title="Renommer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-4-4L4 16z"/><path d="m14 6 4 4"/></svg></button></h2>
    <div class="row-labels"><span class="provider">Consultation</span>
    <span class="folder-chip" hidden><span class="dot" aria-hidden="true"></span><span class="name"></span></span>
    <div class="tags"></div></div>
    <p class="figures"></p><p class="dates"></p></div>
    <div class="actions"><button type="button" class="open">Comparer</button>
    <button class="move" type="button" aria-haspopup="menu" title="Ranger dans un dossier">Ranger ▾</button>
    <button type="button" class="show-sources" aria-expanded="false"></button></div>
    <ul class="source-rows" hidden></ul>`;
  const title = item.querySelector("button")!;
  title.textContent = group.title;
  openOnRow(item, open);
  title.onclick = item.querySelector<HTMLButtonElement>(".open")!.onclick = open;
  const provider = item.querySelector(".provider")!;
  // Its sites before its name, as a conversation's site is before its own.
  provider.insertAdjacentHTML("afterbegin", group.participants.map(site => providerIcon(site)).join(""));
  const n = group.consultation.turns.length;
  // The sites are in the badge: in the columns, the questions alone; in a narrow row, the sites too.
  const figures = item.querySelector(".figures")!;
  const named = document.createElement("span");
  named.className = "consultation-sites";
  named.textContent = group.participants.map(site => sites[site]).join(" · ") + " — ";
  figures.append(named, n + (n === 1 ? " question" : " questions"));
  // « Mise à jour le … », the date alone in the columns.
  const dates = item.querySelector(".dates")!;
  if (date) {
    const label = Object.assign(document.createElement("span"), { className: "date-label", textContent: "Mise à jour le " });
    dates.append(label, Object.assign(document.createElement("span"), { className: "updated", textContent: date }));
  }
  const list = item.querySelector("ul")!;
  const toggle = item.querySelector<HTMLButtonElement>(".show-sources")!;
  toggle.hidden = !group.sources.length;
  const reveal = (show: boolean) => {
    toggle.setAttribute("aria-expanded", String(show));
    toggle.textContent = show ? "Masquer les conversations" : "Conversations sources (" + group.sources.length + ") ▾";
    list.hidden = !show;
    if (show && !list.childElementCount) list.append(...group.sources.map(sourceRow));
  };
  toggle.onclick = event => {
    reveal(list.hidden);
    // Clicked with the mouse: let go, so that the row's actions leave with the pointer; the keyboard keeps it.
    if (event.detail > 0) toggle.blur();
  };
  reveal(expanded);
  return item;
}
