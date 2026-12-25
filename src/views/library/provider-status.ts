import { openExternalUrl } from "../../platform/bridge";
import { sites, siteHomes, type Site } from "../../shared/web-providers";
import type { ConnectionResult, ConnectionStatus } from "../../shared/provider-connection";
import { pluginRegistry } from "../../plugins/registry";
import { freshRelaySession } from "./relay";

const key = "archivist.providerConnection.";
const maxAge = 60 * 60 * 1000;
const labels: Record<ConnectionStatus, string> = {
  connected: "Connecté",
  login: "Connexion requise",
  verification: "Vérification requise",
  unavailable: "Indisponible",
  unknown: "Non vérifié"
};
interface Checked extends ConnectionResult { checkedAt: number }
const checking = new Map<Site, Promise<void>>();

export function providerStatus(site: Site) {
  let record: Checked | undefined;
  try {
    const saved = JSON.parse(localStorage.getItem(key + site) ?? "null") as Checked | null;
    if (saved && Object.hasOwn(labels, saved.status) && Number.isFinite(saved.checkedAt) && typeof saved.detail === "string") record = saved;
  } catch {}
  const fresh = record && Date.now() - record.checkedAt < maxAge;
  const status = fresh && record ? record.status : "unknown";
  const busy = checking.has(site);
  const available = Boolean(fresh && record && status === "unknown" && record.ready !== false);
  const label = busy ? "Vérification…" : available ? "Saisie disponible · compte à confirmer" : labels[status];
  const date = record ? new Date(record.checkedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "";
  const detail = busy ? "Lecture du site via le relais." : fresh && record ? record.detail : record ? "Dernière vérification ancienne." : "Connexion pas encore vérifiée.";
  return { status: busy ? "checking" : available ? "available" : status, label, detail: detail + (date ? " Vérifié le " + date + "." : "") };
}

/** A link is separate from the engine-selection button so it can open the login page. */
export function openProvider(site: Site): void {
  openExternalUrl(siteHomes[site]);
}

function paint(element: HTMLElement, site: Site): void {
  const state = providerStatus(site);
  element.dataset.connection = state.status;
  element.title = sites[site] + " · " + state.label + ". " + state.detail;
  if (element.classList.contains("provider-status-label")) {
    element.textContent = state.label;
    element.title += state.status === "login" || state.status === "verification" ? " Ouvrir le site." : " Actualiser la connexion.";
  } else element.setAttribute("aria-label", sites[site] + " · " + state.label);
}

export function providerIndicator(site: Site, icon: Element): Element {
  const holder = document.createElement("span");
  holder.className = "provider-status-icon";
  holder.setAttribute("role", "img");
  holder.dataset.connectionSite = site;
  holder.append(icon);
  paint(holder, site);
  return holder;
}

export function providerStatusLabel(site: Site): HTMLButtonElement {
  const label = document.createElement("button");
  label.type = "button";
  label.className = "provider-status-label";
  label.dataset.connectionSite = site;
  label.onclick = () => {
    const { status } = providerStatus(site);
    if (status === "login" || status === "verification") openProvider(site);
    else void verifyProvider(site);
  };
  paint(label, site);
  return label;
}

function refreshIndicators() {
  const roots: (Document | ShadowRoot)[] = [document];
  const reader = document.getElementById("reader-content")?.shadowRoot;
  if (reader) roots.push(reader);
  for (const root of roots) for (const element of root.querySelectorAll<HTMLElement>("[data-connection-site]")) {
    const site = element.dataset.connectionSite as Site;
    if (Object.hasOwn(sites, site)) paint(element, site);
  }
}

globalThis.window?.addEventListener("focus", refreshIndicators);
globalThis.window?.addEventListener("storage", event => { if (!event.key || event.key.startsWith(key)) refreshIndicators(); });

export function verifyProvider(site: Site): Promise<void> {
  const existing = checking.get(site);
  if (existing) return existing;
  const task = Promise.resolve().then(async () => {
    const plugin = pluginRegistry.relayPlugin();
    let result: ConnectionResult;
    if (plugin?.checkConnection) {
      try { result = await plugin.checkConnection(site); }
      catch { result = { status: "unavailable", detail: "Impossible de vérifier le site via le relais." }; }
    } else if (plugin) {
      const session = freshRelaySession(site);
      try { result = await session.checkConnection(); }
      catch { result = { status: "unavailable", detail: "Impossible de vérifier le site via le relais." }; }
      finally { await session.end().catch(() => {}); }
    } else {
      result = { status: "unavailable", detail: "Le plugin de relais web n’est pas actif." };
    }
    try { localStorage.setItem(key + site, JSON.stringify({ ...result, checkedAt: Date.now() })); } catch {}
  }).finally(() => {
    checking.delete(site);
    refreshIndicators();
  });
  checking.set(site, task);
  refreshIndicators();
  return task;
}
