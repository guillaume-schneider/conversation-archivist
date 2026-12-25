import type { ListSort } from "./list-prefs";

const monthFormat = new Intl.DateTimeFormat("fr-FR", { month: "long" });
const monthYearFormat = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });

function capitalize(text: string): string {
  return text ? text.charAt(0).toLocaleUpperCase("fr") + text.slice(1) : text;
}

/** Human-friendly French chronological bucket for a date-sorted archive list. */
export function dateGroupLabel(iso: string, now = new Date()): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "Autres";
  const date = new Date(time);

  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startToday - startDate) / 86_400_000);

  if (diffDays <= 0) return "Aujourd’hui";
  if (diffDays === 1) return "Hier";
  if (diffDays < 7) return "Cette semaine";
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()) return "Ce mois-ci";
  if (date.getFullYear() === now.getFullYear()) return capitalize(monthFormat.format(date));
  return capitalize(monthYearFormat.format(date));
}

/**
 * Interleaves subtle chronological group headers (`<li class="date-group">`) when the list
 * is sorted by update or creation date. Non-date sorts return the rendered items directly.
 */
export function groupListNodes<T extends { createdAt: string; updatedAt: string }>(
  items: T[],
  sort: ListSort,
  renderItem: (item: T) => HTMLElement,
  now = new Date()
): HTMLElement[] {
  if (sort !== "updated" && sort !== "created") {
    return items.map(renderItem);
  }
  const nodes: HTMLElement[] = [];
  let currentLabel = "";
  for (const item of items) {
    const label = dateGroupLabel(sort === "created" ? item.createdAt : item.updatedAt, now);
    if (label !== currentLabel) {
      currentLabel = label;
      const header = document.createElement("li");
      header.className = "date-group";
      header.setAttribute("role", "presentation");
      header.textContent = label;
      nodes.push(header);
    }
    nodes.push(renderItem(item));
  }
  return nodes;
}
