import "./list-filters.css";
import type { Analysis } from "../../data/analyses";
import type { ArchiveSummary, Provider } from "../../data/schema";
import type { Engine, EngineRef } from "../../engines/engine";
import { providerIcon } from "../../shared/provider-icons";
import { providerNames } from "../export/ai-exporter";
import type { Group } from "./consultation-list";
import { LIST_SORTS, type ListSort } from "./list-prefs";

export type TypeFilter = "" | "conversations" | "consultations";
export type SourceFilter = Provider | (string & {});
export type PeriodFilter = "" | "today" | "7d" | "30d" | "year";
export type PropertyFilter = "images" | "files" | "analyst" | "brins";

export interface ListFilters {
  type: TypeFilter;
  sources: SourceFilter[];
  images: boolean;
  files: boolean;
  analyst: boolean;
  brins: boolean;
  period: PeriodFilter;
}

export const EMPTY_FILTERS: ListFilters = {
  type: "",
  sources: [],
  images: false,
  files: false,
  analyst: false,
  brins: false,
  period: ""
};

export const KNOWN_SOURCE_ORDER: Provider[] = ["chatgpt", "claude", "gemini", "claude-code", "codex", "brinfolio"];

/** Maps a CLI agent id or name to its provider icon key. */
export function agentIconProvider(cliOrName: string): Provider {
  if (/codex/i.test(cliOrName)) return "codex";
  if (/antigravity|agy|gemini/i.test(cliOrName)) return "gemini";
  return "claude-code";
}

/**
 * Display badge (icon, label, filter target) for an archive row in the library list.
 * Conversations held in Brinfolio with a single CLI agent (e.g. Antigravity CLI, Claude Code,
 * Codex CLI) surface that agent's icon and name instead of the generic « Brinfolio » badge.
 */
export function summaryBadge(summary: Pick<ArchiveSummary, "provider" | "engines">): { icon: string; label: string; filter: SourceFilter } {
  if (summary.provider === "brinfolio" && summary.engines?.length === 1 && summary.engines[0]!.kind === "agent") {
    const engine = summary.engines[0]!;
    return {
      icon: providerIcon(agentIconProvider(engine.name)),
      label: engine.name,
      filter: engine.id
    };
  }
  return {
    icon: providerIcon(summary.provider),
    label: providerNames[summary.provider],
    filter: summary.provider
  };
}

export const TYPE_OPTIONS: { value: Exclude<TypeFilter, "">; label: string }[] = [
  { value: "conversations", label: "Conversations" },
  { value: "consultations", label: "Consultations" }
];

export const PROPERTY_LABELS: Record<PropertyFilter, string> = {
  images: "Avec images",
  files: "Avec fichiers",
  analyst: "Avec Analyste",
  brins: "Avec brins"
};

export const PERIOD_OPTIONS: { value: PeriodFilter; label: string; shortLabel: string }[] = [
  { value: "", label: "Toutes les dates", shortLabel: "Toutes" },
  { value: "today", label: "Aujourd’hui", shortLabel: "Aujourd’hui" },
  { value: "7d", label: "7 derniers jours", shortLabel: "7 jours" },
  { value: "30d", label: "30 derniers jours", shortLabel: "30 jours" },
  { value: "year", label: "Cette année", shortLabel: "Cette année" }
];

const TOP_SOURCES_LIMIT = 5;

export type ListItem = ArchiveSummary | Group;

export function sourceLabel(source: SourceFilter): string {
  return providerNames[source as Provider] ?? source;
}

export function activeFilterCount(filters: ListFilters): number {
  return (filters.type ? 1 : 0)
    + filters.sources.length
    + (filters.images ? 1 : 0)
    + (filters.files ? 1 : 0)
    + (filters.analyst ? 1 : 0)
    + (filters.brins ? 1 : 0)
    + (filters.period ? 1 : 0);
}

export function hasActiveFilters(filters: ListFilters): boolean {
  return activeFilterCount(filters) > 0;
}

const IMPLICIT_RELAY_IDS = new Set(["relay:chatgpt", "relay:claude", "relay:gemini"]);

export function itemEngineRefs(item: ListItem): EngineRef[] {
  const seen = new Map<string, EngineRef>();
  const add = (ref?: EngineRef) => {
    if (!ref || IMPLICIT_RELAY_IDS.has(ref.id) || seen.has(ref.id)) return;
    seen.set(ref.id, ref);
  };
  if ("consultation" in item) {
    for (const turn of item.consultation.turns) {
      for (const answer of turn.answers) add(answer.engine);
    }
    for (const source of item.sources) {
      for (const ref of source.engines ?? []) add(ref);
    }
  } else {
    for (const ref of item.engines ?? []) add(ref);
  }
  return [...seen.values()];
}

export function itemSources(item: ListItem): SourceFilter[] {
  const set = new Set<SourceFilter>();
  if ("consultation" in item) {
    for (const site of item.participants) set.add(site);
    for (const source of item.sources) set.add(source.provider);
  } else {
    set.add(item.provider);
  }
  for (const ref of itemEngineRefs(item)) set.add(ref.id);
  return [...set];
}

export function itemHasImages(item: ListItem): boolean {
  return "consultation" in item ? item.sources.some(source => source.imageCount > 0) : item.imageCount > 0;
}

export function itemHasFiles(item: ListItem): boolean {
  return "consultation" in item ? item.sources.some(source => source.fileCount > 0) : item.fileCount > 0;
}

export function itemHasAnalyst(item: ListItem, dialogues: Map<string, Analysis>): boolean {
  if ("consultation" in item) return item.consultation.turns.some(turn => (turn.analysis?.length ?? 0) > 0);
  return (dialogues.get(item.key)?.turns.length ?? 0) > 0;
}

export function itemHasBrins(item: ListItem): boolean {
  return "consultation" in item ? item.sources.some(source => (source.brinCount ?? 0) > 0) : (item.brinCount ?? 0) > 0;
}

export function inPeriod(updatedAt: string, period: PeriodFilter, now = new Date()): boolean {
  if (!period) return true;
  const time = Date.parse(updatedAt);
  if (Number.isNaN(time)) return false;
  if (period === "today") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return time >= start;
  }
  if (period === "7d") return time >= now.getTime() - 7 * 86_400_000;
  if (period === "30d") return time >= now.getTime() - 30 * 86_400_000;
  return new Date(time).getFullYear() === now.getFullYear();
}

export function matchesListFilters(item: ListItem, filters: ListFilters, dialogues: Map<string, Analysis>, now = new Date()): boolean {
  if (filters.type === "conversations" && "consultation" in item) return false;
  if (filters.type === "consultations" && !("consultation" in item)) return false;
  if (filters.sources.length > 0 && !itemSources(item).some(source => filters.sources.includes(source))) return false;
  if (filters.images && !itemHasImages(item)) return false;
  if (filters.files && !itemHasFiles(item)) return false;
  if (filters.analyst && !itemHasAnalyst(item, dialogues)) return false;
  if (filters.brins && !itemHasBrins(item)) return false;
  if (filters.period && !inPeriod(item.updatedAt, filters.period, now)) return false;
  return true;
}

export function filterListItems(items: ListItem[], filters: ListFilters, dialogues: Map<string, Analysis>, now = new Date()): ListItem[] {
  if (!hasActiveFilters(filters)) return items;
  return items.filter(item => matchesListFilters(item, filters, dialogues, now));
}

export function toggleSourceFilter(filters: ListFilters, source: SourceFilter): ListFilters {
  const active = filters.sources.includes(source);
  return {
    ...filters,
    sources: active ? filters.sources.filter(each => each !== source) : [...filters.sources, source]
  };
}

const VALID_TYPES = new Set<string>(["conversations", "consultations"]);
const VALID_PERIODS = new Set<string>(PERIOD_OPTIONS.map(option => option.value).filter(Boolean));

/** Reads active list filters from URL query parameters. */
export function filtersFromParams(params: URLSearchParams): ListFilters {
  const rawType = params.get("type") ?? "";
  const type = (VALID_TYPES.has(rawType) ? rawType : "") as TypeFilter;
  const rawSources = (params.get("source") ?? "")
    .split(",")
    .map(s => s.trim())
    .filter(s => s.length > 0 && s !== "consultation");
  const sources = [...new Set(rawSources)];
  const rawPeriod = params.get("period") ?? "";
  const period = (VALID_PERIODS.has(rawPeriod) ? rawPeriod : "") as PeriodFilter;
  return {
    type,
    sources,
    images: params.get("images") === "1",
    files: params.get("files") === "1",
    analyst: params.get("analyst") === "1",
    brins: params.get("brins") === "1",
    period
  };
}

/** Writes active list filters into URL query parameters (omitting empty defaults). */
export function writeFiltersToParams(params: URLSearchParams, filters: ListFilters): void {
  for (const key of ["type", "source", "images", "files", "analyst", "brins", "period"]) params.delete(key);
  if (filters.type) params.set("type", filters.type);
  if (filters.sources.length) params.set("source", filters.sources.join(","));
  if (filters.images) params.set("images", "1");
  if (filters.files) params.set("files", "1");
  if (filters.analyst) params.set("analyst", "1");
  if (filters.brins) params.set("brins", "1");
  if (filters.period) params.set("period", filters.period);
}

export interface FilterUiTargets {
  toggle: HTMLButtonElement;
  badge: HTMLElement;
  popover: HTMLElement;
  activeBar: HTMLElement;
}

export interface SortOption {
  current: ListSort;
  onChange: (sort: ListSort) => void;
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Updates the « Filtres » button badge, the popover sections, and the active-filters strip. */
export function renderListFilters(
  targets: FilterUiTargets,
  items: ListItem[],
  filters: ListFilters,
  dialogues: Map<string, Analysis>,
  onChange: (next: ListFilters) => void,
  sort?: SortOption,
  knownEngines: Engine[] = []
): void {
  const count = activeFilterCount(filters);
  targets.toggle.dataset.active = String(count > 0);
  targets.badge.hidden = count === 0;
  targets.badge.textContent = count ? String(count) : "";

  const engineById = new Map<string, Engine>(knownEngines.map(engine => [engine.id, engine]));
  const refNames = new Map<string, string>();
  const sourceCounts = new Map<SourceFilter, number>();
  let conversationCount = 0;
  let consultationCount = 0;
  let imageCount = 0;
  let fileCount = 0;
  let analystCount = 0;
  let brinCount = 0;

  for (const item of items) {
    if ("consultation" in item) consultationCount++;
    else conversationCount++;
    for (const ref of itemEngineRefs(item)) refNames.set(ref.id, ref.name);
    for (const source of itemSources(item)) {
      sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
    }
    if (itemHasImages(item)) imageCount++;
    if (itemHasFiles(item)) fileCount++;
    if (itemHasAnalyst(item, dialogues)) analystCount++;
    if (itemHasBrins(item)) brinCount++;
  }

  const labelOf = (source: SourceFilter): string =>
    providerNames[source as Provider] ?? engineById.get(source)?.name ?? refNames.get(source) ?? source;
  const iconOf = (source: SourceFilter): string => {
    if (source in providerNames) return providerIcon(source as Provider);
    const engine = engineById.get(source);
    if (engine?.kind === "relay" && engine.site) return providerIcon(engine.site);
    if (engine?.kind === "agent") return providerIcon(agentIconProvider(engine.agentCli ?? engine.name));
    return "";
  };

  // Sort sources/moteurs by usage count (most used first), then known providers, then alphabetical.
  const customEngineIds = knownEngines.filter(engine => !IMPLICIT_RELAY_IDS.has(engine.id)).map(engine => engine.id);
  const allSources = new Set<SourceFilter>([...sourceCounts.keys(), ...customEngineIds, ...filters.sources]);
  const knownRank = new Map<string, number>(KNOWN_SOURCE_ORDER.map((s, i) => [s, i]));
  const shownSources = [...allSources].sort((a, b) => {
    const ca = sourceCounts.get(a) ?? 0;
    const cb = sourceCounts.get(b) ?? 0;
    if (ca !== cb) return cb - ca;
    const ra = knownRank.get(a);
    const rb = knownRank.get(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return labelOf(a).localeCompare(labelOf(b), "fr", { sensitivity: "base" });
  });
  const showSources = shownSources.length > 1 || filters.sources.length > 0;
  const showTypes = (conversationCount > 0 && consultationCount > 0) || filters.type !== "";

  const allProps: { key: PropertyFilter; label: string; count: number; active: boolean }[] = [
    { key: "images", label: PROPERTY_LABELS.images, count: imageCount, active: filters.images },
    { key: "files", label: PROPERTY_LABELS.files, count: fileCount, active: filters.files },
    { key: "analyst", label: PROPERTY_LABELS.analyst, count: analystCount, active: filters.analyst },
    { key: "brins", label: PROPERTY_LABELS.brins, count: brinCount, active: filters.brins }
  ];
  const props = allProps.filter(prop => prop.count > 0 || prop.active);

  const makeChip = (label: string, active: boolean, onClick: () => void, options: { count?: number; iconHtml?: string; dataset?: Record<string, string> } = {}) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "filter-chip";
    button.setAttribute("aria-pressed", String(active));
    for (const [key, value] of Object.entries(options.dataset ?? {})) button.dataset[key] = value;
    if (options.iconHtml) button.insertAdjacentHTML("beforeend", options.iconHtml);
    button.append(label);
    if (options.count !== undefined) {
      const badge = document.createElement("span");
      badge.className = "count";
      badge.textContent = String(options.count);
      button.append(badge);
    }
    button.addEventListener("click", onClick);
    return button;
  };

  const makeSection = (title: string, children: HTMLElement[], extraClass = "") => {
    const section = document.createElement("section");
    section.className = "filter-section";
    const heading = document.createElement("h3");
    heading.className = "filter-heading";
    heading.textContent = title;
    const row = document.createElement("div");
    row.className = extraClass ? "filter-options " + extraClass : "filter-options";
    row.append(...children);
    section.append(heading, row);
    return { section, row };
  };

  const sections: HTMLElement[] = [];

  if (showTypes) {
    const typeCounts: Record<Exclude<TypeFilter, "">, number> = {
      conversations: conversationCount,
      consultations: consultationCount
    };
    sections.push(makeSection("Type", TYPE_OPTIONS.map(option =>
      makeChip(
        option.label,
        filters.type === option.value,
        () => onChange({ ...filters, type: filters.type === option.value ? "" : option.value }),
        { count: typeCounts[option.value], dataset: { filterType: option.value } }
      )
    )).section);
  }

  if (showSources) {
    const expanded = targets.popover.dataset.sourcesExpanded === "true";
    const hasOverflow = shownSources.length > TOP_SOURCES_LIMIT;

    if (expanded && hasOverflow) {
      const section = document.createElement("section");
      section.className = "filter-section";
      const head = document.createElement("div");
      head.className = "filter-section-head";
      const heading = document.createElement("h3");
      heading.className = "filter-heading";
      heading.textContent = "Source / Moteur";
      const collapse = document.createElement("button");
      collapse.type = "button";
      collapse.className = "filter-more-link";
      collapse.textContent = "Réduire";
      collapse.addEventListener("click", event => {
        event.stopPropagation();
        delete targets.popover.dataset.sourcesExpanded;
        renderListFilters(targets, items, filters, dialogues, onChange, sort, knownEngines);
      });
      head.append(heading, collapse);

      const query = document.createElement("input");
      query.type = "search";
      query.className = "filter-source-search";
      query.placeholder = "Rechercher un moteur…";
      query.setAttribute("aria-label", "Rechercher un moteur");

      const listEl = document.createElement("div");
      listEl.className = "filter-source-list";
      const ordered = [
        ...shownSources.filter(s => filters.sources.includes(s)),
        ...shownSources.filter(s => !filters.sources.includes(s))
      ];
      for (const source of ordered) {
        const active = filters.sources.includes(source);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "filter-source-row";
        btn.setAttribute("aria-pressed", String(active));
        btn.dataset.filterSource = source;
        const icon = iconOf(source);
        if (icon) btn.insertAdjacentHTML("beforeend", icon);
        const name = document.createElement("span");
        name.className = "filter-source-name";
        name.textContent = labelOf(source);
        const countEl = document.createElement("span");
        countEl.className = "count";
        countEl.textContent = String(sourceCounts.get(source) ?? 0);
        btn.append(name, countEl);
        if (active) {
          const check = document.createElement("span");
          check.className = "filter-source-check";
          check.setAttribute("aria-hidden", "true");
          check.textContent = "✓";
          btn.append(check);
        }
        btn.addEventListener("click", () => onChange(toggleSourceFilter(filters, source)));
        listEl.append(btn);
      }

      query.addEventListener("input", () => {
        const needle = fold(query.value.trim());
        for (const rowEl of listEl.querySelectorAll<HTMLElement>(".filter-source-row")) {
          const name = fold(labelOf(rowEl.dataset.filterSource ?? ""));
          rowEl.hidden = Boolean(needle) && !name.includes(needle);
        }
      });

      section.append(head, query, listEl);
      sections.push(section);
    } else {
      // Top 5 most-used sources/moteurs, always keeping any active source visible.
      const topSet = new Set<SourceFilter>(shownSources.slice(0, TOP_SOURCES_LIMIT));
      for (const active of filters.sources) if (allSources.has(active)) topSet.add(active);
      const visibleSources = shownSources.filter(s => topSet.has(s));
      const hiddenCount = shownSources.length - visibleSources.length;

      const chips = visibleSources.map(source =>
        makeChip(
          labelOf(source),
          filters.sources.includes(source),
          () => onChange(toggleSourceFilter(filters, source)),
          {
            count: sourceCounts.get(source) ?? 0,
            iconHtml: iconOf(source),
            dataset: { filterSource: source }
          }
        )
      );

      if (hiddenCount > 0) {
        const more = document.createElement("button");
        more.type = "button";
        more.className = "filter-more-btn";
        more.textContent = `+ ${hiddenCount} autre${hiddenCount > 1 ? "s" : ""}…`;
        more.addEventListener("click", event => {
          event.stopPropagation();
          targets.popover.dataset.sourcesExpanded = "true";
          renderListFilters(targets, items, filters, dialogues, onChange, sort, knownEngines);
          targets.popover.querySelector<HTMLInputElement>(".filter-source-search")?.focus();
        });
        chips.push(more);
      }

      sections.push(makeSection("Source / Moteur", chips).section);
    }
  }

  if (props.length) {
    sections.push(makeSection("Contenu", props.map(prop =>
      makeChip(
        prop.label,
        prop.active,
        () => onChange({ ...filters, [prop.key]: !prop.active }),
        { count: prop.count, dataset: { filterProp: prop.key } }
      )
    )).section);
  }

  sections.push(makeSection("Date", PERIOD_OPTIONS.map(option =>
    makeChip(
      option.shortLabel,
      filters.period === option.value,
      () => onChange({ ...filters, period: filters.period === option.value ? "" : option.value }),
      { dataset: { filterPeriod: option.value } }
    )
  )).section);

  if (sort) {
    sections.push(makeSection("Trier par", LIST_SORTS.map(option =>
      makeChip(
        option.label,
        sort.current === option.key,
        () => sort.onChange(option.key),
        { dataset: { filterSort: option.key } }
      )
    )).section);
  }

  if (count > 0) {
    const foot = document.createElement("div");
    foot.className = "filter-foot";
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "filter-reset";
    reset.textContent = "Tout effacer";
    reset.addEventListener("click", () => onChange({ ...EMPTY_FILTERS }));
    foot.append(reset);
    sections.push(foot);
  }

  targets.popover.replaceChildren(...sections);

  // Active-filters strip: shown only when at least one filter is active.
  targets.activeBar.hidden = count === 0;
  if (!count) {
    targets.activeBar.replaceChildren();
    return;
  }

  const activeChips: HTMLElement[] = [];
  const makeActiveChip = (label: string, onRemove: () => void, options: { iconHtml?: string; dataset?: Record<string, string> } = {}) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "active-filter-chip";
    button.title = "Retirer le filtre « " + label + " »";
    for (const [key, value] of Object.entries(options.dataset ?? {})) button.dataset[key] = value;
    if (options.iconHtml) button.insertAdjacentHTML("beforeend", options.iconHtml);
    button.append(label);
    const cross = document.createElement("span");
    cross.className = "remove";
    cross.setAttribute("aria-hidden", "true");
    cross.textContent = "×";
    button.append(cross);
    button.addEventListener("click", onRemove);
    return button;
  };

  if (filters.type) {
    const label = TYPE_OPTIONS.find(option => option.value === filters.type)?.label ?? filters.type;
    activeChips.push(makeActiveChip(
      label,
      () => onChange({ ...filters, type: "" }),
      { dataset: { activeType: filters.type } }
    ));
  }
  for (const source of filters.sources) {
    activeChips.push(makeActiveChip(
      labelOf(source),
      () => onChange(toggleSourceFilter(filters, source)),
      { iconHtml: iconOf(source), dataset: { activeSource: source } }
    ));
  }
  for (const key of ["images", "files", "analyst", "brins"] as PropertyFilter[]) {
    if (!filters[key]) continue;
    activeChips.push(makeActiveChip(
      PROPERTY_LABELS[key],
      () => onChange({ ...filters, [key]: false }),
      { dataset: { activeProp: key } }
    ));
  }
  if (filters.period) {
    const label = PERIOD_OPTIONS.find(option => option.value === filters.period)?.label ?? filters.period;
    activeChips.push(makeActiveChip(
      label,
      () => onChange({ ...filters, period: "" }),
      { dataset: { activePeriod: filters.period } }
    ));
  }

  if (count > 1) {
    const clearAll = document.createElement("button");
    clearAll.type = "button";
    clearAll.className = "filter-reset";
    clearAll.textContent = "Tout effacer";
    clearAll.addEventListener("click", () => onChange({ ...EMPTY_FILTERS }));
    activeChips.push(clearAll);
  }

  targets.activeBar.replaceChildren(...activeChips);
}
