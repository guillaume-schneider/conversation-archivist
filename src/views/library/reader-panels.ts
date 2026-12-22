/**
 * The side panel beside a conversation: the Analyste and « Mémoire » share one column, and one
 * head with their two tabs, so that going from one to the other is a click, not a search.
 */
export type ReaderPanel = "analyst" | "memory";

const names: Record<ReaderPanel, string> = { analyst: "✧ Analyste", memory: "Mémoire" };

/** The tabs, `active` selected; `go` opens the other one. Without the Analyste, only the title. */
export function panelTabs(active: ReaderPanel, panels: ReaderPanel[], go: (panel: ReaderPanel) => void): HTMLElement {
  if (panels.length < 2) {
    const title = document.createElement("strong");
    title.className = "panel-title";
    title.textContent = names[active];
    return title;
  }
  const tabs = document.createElement("div");
  tabs.className = "panel-tabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Panneau");
  for (const panel of panels) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.setAttribute("role", "tab");
    tab.dataset.panel = panel;
    tab.textContent = names[panel];
    tab.setAttribute("aria-selected", String(panel === active));
    tab.tabIndex = panel === active ? 0 : -1;
    tab.addEventListener("click", () => { if (panel !== active) go(panel); });
    tabs.append(tab);
  }
  tabs.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const next = panels.find(panel => panel !== active);
    if (next) go(next);
  });
  return tabs;
}
