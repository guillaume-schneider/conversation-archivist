/**
 * The side panel beside a conversation: the Analyste and « Mémoire » share one column, and one
 * head with their two tabs, so that going from one to the other is a click, not a search.
 */
export type ReaderPanel = "analyst" | "memory";

const names: Record<ReaderPanel, string> = { analyst: "✧ Analyste", memory: "Mémoire" };

/** Proposals waiting in a panel, on its tab: « Mémoire 3 ». Nothing when none. */
export function markTab(tabs: HTMLElement | undefined, panel: ReaderPanel, waiting: number) {
  const tab = tabs?.querySelector<HTMLElement>('[data-panel="' + panel + '"]');
  if (!tab) return;
  tab.querySelector(".panel-tab-count")?.remove();
  if (!waiting) return tab.removeAttribute("title");
  const count = document.createElement("span");
  count.className = "panel-tab-count";
  count.textContent = String(waiting);
  tab.append(count);
  tab.title = waiting + (waiting > 1 ? " propositions attendent" : " proposition attend") + " votre accord";
}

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
