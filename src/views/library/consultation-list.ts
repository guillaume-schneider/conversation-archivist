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

/** A projection only. File operations, brin references and exports still use the real keys. */
export function libraryItems(archives: ArchiveSummary[], consultations: Consultation[], includeUnfiled: boolean) {
  const sources = new Map(archives.map(a => [a.key, a]));
  const grouped = new Set<string>();
  const items: (ArchiveSummary | Group)[] = [];
  for (const consultation of consultations) {
    const first = consultation.turns[0];
    if (!first) continue;
    const turns = consultation.turns.flatMap(t => [t, ...(t.analysis ?? [])]);
    const keys = sourceKeys(consultation);
    const members: ArchiveSummary[] = [];
    for (const key of keys) {
      const member = sources.get(key);
      if (member) {
        grouped.add(key);
        members.push(member);
      }
    }
    if (!members.length && !includeUnfiled) continue;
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
  const text = [group.title, ...(group.consultation.decisions ?? []), ...group.participants.map(site => sites[site]),
    ...turns.flatMap(t => [t.question, ...t.answers.map(a => a.markdown)])].join(" ")
    .normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return terms.every(term => text.includes(term));
}

export function consultationRow(group: Group, open: () => void, sourceRow: (a: ArchiveSummary) => HTMLElement,
  date: string, expanded: boolean) {
  const item = document.createElement("li");
  item.className = "archive consultation-row";
  item.dataset.consultation = group.consultation.id;
  item.innerHTML = `<div class="archive-main"><span class="provider">Consultation</span>
    <h2><button class="title" type="button"></button></h2>
    <p class="figures"></p><p class="dates"></p></div>
    <div class="actions"><button type="button" class="open">Comparer</button>
    <button type="button" class="show-sources" aria-expanded="false"></button></div>
    <ul class="source-rows" hidden></ul>`;
  const title = item.querySelector("button")!;
  title.textContent = group.title;
  title.onclick = item.querySelector<HTMLButtonElement>(".open")!.onclick = open;
  const provider = item.querySelector(".provider")!;
  for (const site of group.participants) provider.insertAdjacentHTML("beforeend", providerIcon(site));
  const n = group.consultation.turns.length;
  item.querySelector(".figures")!.textContent = group.participants.map(site => sites[site]).join(" · ") +
    " — " + n + (n === 1 ? " question" : " questions");
  item.querySelector(".dates")!.textContent = date;
  const list = item.querySelector("ul")!;
  const toggle = item.querySelector<HTMLButtonElement>(".show-sources")!;
  toggle.hidden = !group.sources.length;
  const reveal = (show: boolean) => {
    toggle.setAttribute("aria-expanded", String(show));
    toggle.textContent = show ? "Masquer les conversations" : "Conversations sources (" + group.sources.length + ") ▾";
    list.hidden = !show;
    if (show && !list.childElementCount) list.append(...group.sources.map(sourceRow));
  };
  toggle.onclick = () => reveal(list.hidden);
  reveal(expanded);
  return item;
}
