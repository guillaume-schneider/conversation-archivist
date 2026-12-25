import "./list-filters.css";
import { webSites } from "../../shared/web-providers";
import type { Analysis } from "../../data/analyses";
import type { ArchiveSummary, Provider } from "../../data/schema";
import { providerIcon } from "../../shared/provider-icons";
import { providerNames } from "../export/ai-exporter";
import type { Group } from "./consultation-list";
import { LIST_SORTS, type ListSort } from "./list-prefs";

export type SourceFilter = Provider | "consultation";
export type PeriodFilter = "" | "today" | "7d" | "30d" | "year";
export type PropertyFilter = "images" | "files" | "analyst" | "brins";

export interface ListFilters {
  sources: SourceFilter[];
  images: boolean;
  files: boolean;
  analyst: boolean;
  brins: boolean;
  period: PeriodFilter;
}

export const EMPTY_FILTERS: ListFilters = {
  sources: [],
  images: false,
  files: false,
  analyst: false,
  brins: false,
  period: ""
};

export const SOURCE_ORDER: SourceFilter[] = [...webSites, "claude-code", "codex", "brinfolio", "consultation"];

export const SOURCE_LABELS: Record<SourceFilter, string> = {
  ...providerNames,
  consultation: "Consultation"
};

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

export type ListItem = ArchiveSummary | Group;

export function activeFilterCount(filters: ListFilters): number {
  return filters.sources.length
    + (filters.images ? 1 : 0)
    + (filters.files ? 1 : 0)
    + (filters.analyst ? 1 : 0)
    + (filters.brins ? 1 : 0)
    + (filters.period ? 1 : 0);
}

export function hasActiveFilters(filters: ListFilters): boolean {
  return activeFilterCount(filters) > 0;
}

export function itemSource(item: ListItem): SourceFilter {
  return "consultation" in item ? "consultation" : item.provider;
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
  if (filters.sources.length > 0 && !filters.sources.includes(itemSource(item))) return false;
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

const VALID_SOURCES = new Set<string>(SOURCE_ORDER);
const VALID_PERIODS = new Set<string>(PERIOD_OPTIONS.map(option => option.value).filter(Boolean));

/** Reads active list filters from URL query parameters. */
export function filtersFromParams(params: URLSearchParams): ListFilters {
  const rawSources = (params.get("source") ?? "").split(",").map(s => s.trim()).filter(s => VALID_SOURCES.has(s)) as SourceFilter[];
  const sources = [...new Set(rawSources)];
  const rawPeriod = params.get("period") ?? "";
  const period = (VALID_PERIODS.has(rawPeriod) ? rawPeriod : "") as PeriodFilter;
  return {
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
  for (const key of ["source", "images", "files", "analyst", "brins", "period"]) params.delete(key);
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

/** Updates the « Filtres » button badge, the popover sections, and the active-filters strip. */
export function renderListFilters(
  targets: FilterUiTargets,
  items: ListItem[],
  filters: ListFilters,
  dialogues: Map<string, Analysis>,
  onChange: (next: ListFilters) => void,
  sort?: SortOption
): void {
  const count = activeFilterCount(filters);
  targets.toggle.dataset.active = String(count > 0);
  targets.badge.hidden = count === 0;
  targets.badge.textContent = count ? String(count) : "";

  const sourceCounts = new Map<SourceFilter, number>();
  let imageCount = 0;
  let fileCount = 0;
  let analystCount = 0;
  let brinCount = 0;

  for (const item of items) {
    const source = itemSource(item);
    sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
    if (itemHasImages(item)) imageCount++;
    if (itemHasFiles(item)) fileCount++;
    if (itemHasAnalyst(item, dialogues)) analystCount++;
    if (itemHasBrins(item)) brinCount++;
  }

  const shownSources = SOURCE_ORDER.filter(source => (sourceCounts.get(source) ?? 0) > 0 || filters.sources.includes(source));
  const showSources = shownSources.length > 1 || filters.sources.length > 0;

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

  const makeSection = (title: string, children: HTMLElement[]) => {
    const section = document.createElement("section");
    section.className = "filter-section";
    const heading = document.createElement("h3");
    heading.className = "filter-heading";
    heading.textContent = title;
    const row = document.createElement("div");
    row.className = "filter-options";
    row.append(...children);
    section.append(heading, row);
    return section;
  };

  const sections: HTMLElement[] = [];

  if (showSources) {
    sections.push(makeSection("Source", shownSources.map(source =>
      makeChip(
        SOURCE_LABELS[source],
        filters.sources.includes(source),
        () => onChange(toggleSourceFilter(filters, source)),
        {
          count: sourceCounts.get(source) ?? 0,
          iconHtml: source === "consultation" ? "" : providerIcon(source),
          dataset: { filterSource: source }
        }
      )
    )));
  }

  if (props.length) {
    sections.push(makeSection("Contenu", props.map(prop =>
      makeChip(
        prop.label,
        prop.active,
        () => onChange({ ...filters, [prop.key]: !prop.active }),
        { count: prop.count, dataset: { filterProp: prop.key } }
      )
    )));
  }

  sections.push(makeSection("Date", PERIOD_OPTIONS.map(option =>
    makeChip(
      option.shortLabel,
      filters.period === option.value,
      () => onChange({ ...filters, period: filters.period === option.value ? "" : option.value }),
      { dataset: { filterPeriod: option.value } }
    )
  )));

  if (sort) {
    sections.push(makeSection("Trier par", LIST_SORTS.map(option =>
      makeChip(
        option.label,
        sort.current === option.key,
        () => sort.onChange(option.key),
        { dataset: { filterSort: option.key } }
      )
    )));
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

  for (const source of filters.sources) {
    activeChips.push(makeActiveChip(
      SOURCE_LABELS[source],
      () => onChange(toggleSourceFilter(filters, source)),
      { iconHtml: source === "consultation" ? "" : providerIcon(source), dataset: { activeSource: source } }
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
