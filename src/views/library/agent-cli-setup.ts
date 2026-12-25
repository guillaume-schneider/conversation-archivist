import "./agent-cli-setup.css";
import { saveEngine } from "../../data/engines";
import { agentClis, type AgentCli, type Engine } from "../../engines/engine";
import { providerIcon } from "../../shared/provider-icons";
import { connectHost, type HostConnection } from "../../sync/central";
import { loadAgentModels } from "./agent-session";
import { showToast } from "./toast";

/** Host version exposing agentStatus, agentInstall, agentLogin, and agentMcp. */
export const HOST_AGENT_SETUP = 10;

export interface AgentCliInfo {
  cli: AgentCli;
  label: string;
  installed: boolean;
  path?: string;
  version?: string;
  loggedIn: boolean;
  mcpConnected: boolean;
}

export interface AgentCliGroupHooks {
  engines: Engine[];
  edit(engine: Engine): void;
  remove(engine: Engine): void;
  redraw(message?: string): Promise<void>;
}

/** Client-side cache so opening/leaving Edit or Settings is instantaneous (0 ms). */
const CACHE_TTL = 60_000;
let cachedStatuses: Map<AgentCli, AgentCliInfo> | undefined;
let cachedHost: HostConnection | undefined;
let cachedAt = 0;
let inflight: Promise<void> | undefined;

async function fetchStatuses(force = false): Promise<{ statuses: Map<AgentCli, AgentCliInfo>; host: HostConnection | undefined }> {
  if (!force && cachedStatuses && Date.now() - cachedAt < CACHE_TTL) {
    return { statuses: cachedStatuses, host: cachedHost };
  }
  inflight ??= (async () => {
    const host = await connectHost().catch(() => undefined);
    cachedHost = host;
    const map = new Map<AgentCli, AgentCliInfo>();
    if (host && host.version >= HOST_AGENT_SETUP) {
      const reply = await host.request<{ agents?: AgentCliInfo[] }>("agentStatus").catch(() => undefined);
      for (const info of reply?.agents ?? []) map.set(info.cli, info);
    }
    cachedStatuses = map;
    cachedAt = Date.now();
    // Warm the model catalog cache in the background for installed CLIs.
    for (const info of map.values()) {
      if (info.installed) void loadAgentModels(info.cli).catch(() => {});
    }
  })().finally(() => { inflight = undefined; });
  await inflight;
  return { statuses: cachedStatuses ?? new Map(), host: cachedHost };
}

export function invalidateAgentStatusCache(): void {
  cachedAt = 0;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function btn(text: string, onClick: () => void, className = "engine-edit"): HTMLButtonElement {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function cliIcon(cli: AgentCli): Element {
  const provider = cli === "codex" ? "codex" : cli === "agy" ? "gemini" : "claude-code";
  const tpl = document.createElement("template");
  tpl.innerHTML = providerIcon(provider);
  const svg = tpl.content.firstElementChild!;
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  return svg;
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Renders the unified, compact « Agents CLI » group inside Paramètres → Moteurs.
 * Renders immediately from cache (0 ms) and refreshes CLI status asynchronously in the background.
 */
export function renderAgentCliGroup(hooks: AgentCliGroupHooks): HTMLElement {
  const wrap = make("div", "agent-cli-group");
  const head = make("div", "agent-cli-head");
  const title = make("h4", "pane-sub engine-group-title", "Agents CLI");
  title.id = "engine-group-agent";
  if (hooks.engines.length) title.append(make("span", "pane-count", String(hooks.engines.length)));
  const refreshBtn = btn("Actualiser", () => void refresh(true), "engine-quiet");
  head.append(title, refreshBtn);

  const list = make("ul", "engine-list agent-cli-list");
  list.setAttribute("aria-labelledby", title.id);
  list.dataset.group = "agent";

  const dot = (label: string, state: "ok" | "warn" | "idle" | "busy") => {
    const el = make("span", "agent-cli-check", label);
    el.dataset.state = state;
    return el;
  };

  async function runInstall(
    cli: AgentCli,
    label: string,
    update: boolean,
    checksEl: HTMLElement,
    trigger?: HTMLButtonElement
  ): Promise<void> {
    const host = cachedHost ?? await connectHost().catch(() => undefined);
    if (!host || host.version < HOST_AGENT_SETUP) {
      showToast("Démarrez l’app locale (npm run app) ou mettez à jour la base centrale.", { tone: "error" });
      return;
    }
    const prevLabel = trigger?.textContent ?? "";
    const prevChecks = [...checksEl.childNodes];
    if (trigger) {
      trigger.disabled = true;
      trigger.textContent = update ? "Mise à jour…" : "Installation…";
    }
    checksEl.replaceChildren(dot(update ? "mise à jour en cours…" : "installation en cours…", "busy"));
    showToast(`${update ? "Mise à jour" : "Installation"} de ${label} lancée…`, { tone: "info" });
    try {
      const { chat } = await host.request<{ chat: string }>("agentInstall", { cli, update });
      for (;;) {
        const read = await host.request<{ text: string; done: boolean; failed?: string }>("chatRead", { chat });
        if (read.failed) {
          showToast(read.failed, { tone: "error", duration: 6000 });
          checksEl.replaceChildren(...prevChecks);
          return;
        }
        if (read.done) break;
        await pause(450);
      }
      invalidateAgentStatusCache();
      showToast(`${label} ${update ? "mis à jour" : "installé"} avec succès.`, { tone: "ok" });
      await refresh(true);
    } catch (error) {
      showToast("Installation impossible : " + (error instanceof Error ? error.message : String(error)), { tone: "error", duration: 6000 });
      checksEl.replaceChildren(...prevChecks);
    } finally {
      if (trigger) {
        trigger.disabled = false;
        trigger.textContent = prevLabel;
      }
    }
  }

  async function runLogin(cli: AgentCli, label: string): Promise<void> {
    const host = cachedHost ?? await connectHost().catch(() => undefined);
    if (!host || host.version < HOST_AGENT_SETUP) {
      showToast("Démarrez l’app locale (npm run app) ou mettez à jour la base centrale.", { tone: "error" });
      return;
    }
    try {
      const res = await host.request<{ launched: boolean; command: string }>("agentLogin", { cli });
      showToast(
        res.launched
          ? `Fenêtre de connexion ouverte pour ${label}. Validez dans votre navigateur.`
          : `Lancez dans votre terminal : ${res.command}`,
        { tone: "info", duration: 5000 }
      );
      const recheck = () => {
        window.removeEventListener("focus", recheck);
        invalidateAgentStatusCache();
        void refresh(true);
      };
      window.addEventListener("focus", recheck, { once: true });
    } catch (error) {
      showToast("Connexion impossible : " + (error instanceof Error ? error.message : String(error)), { tone: "error" });
    }
  }

  async function runMcp(cli: AgentCli, label: string, trigger?: HTMLButtonElement): Promise<void> {
    const host = cachedHost ?? await connectHost().catch(() => undefined);
    if (!host || host.version < HOST_AGENT_SETUP) return;
    if (trigger) trigger.disabled = true;
    try {
      await host.request<{ configured: boolean; file: string }>("agentMcp", { cli });
      invalidateAgentStatusCache();
      showToast(`Serveur MCP Brinfolio branché sur ${label}.`, { tone: "ok" });
      await refresh(true);
    } catch (error) {
      showToast("Branchement MCP impossible : " + (error instanceof Error ? error.message : String(error)), { tone: "error" });
    } finally {
      if (trigger) trigger.disabled = false;
    }
  }

  async function addAsEngine(cli: AgentCli): Promise<void> {
    try {
      const saved = await saveEngine({ name: agentClis[cli], kind: "agent", agentCli: cli });
      showToast(`« ${saved.name} » ajouté comme moteur.`, { tone: "ok" });
      await hooks.redraw();
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), { tone: "error" });
    }
  }

  function buildCard(cli: AgentCli, engine: Engine | undefined, statuses: Map<AgentCli, AgentCliInfo>, canManage: boolean): HTMLLIElement {
    const info = statuses.get(cli);
    const label = engine?.name ?? info?.label ?? agentClis[cli];
    const li = make("li", "engine-item agent-cli-row");

    // Row 1: default icon + title + version + subtitle on left; Edit + ⋯ on right.
    const top = make("div", "agent-cli-top");
    const iconWrap = make("span", "engine-icon");
    iconWrap.dataset.group = "agent";
    iconWrap.append(cliIcon(cli));

    const text = make("div", "engine-text");
    const titleRow = make("div", "agent-cli-title-row");
    titleRow.append(make("span", "engine-name", label));
    if (info?.installed && info.version) {
      titleRow.append(make("span", "agent-cli-version", "v" + info.version));
    }

    const subRow = make("div", "agent-cli-sub");
    if (engine) {
      const modelLabel = engine.model ?? "Modèle par défaut";
      const cwdName = engine.agentCwd ? engine.agentCwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : "";
      const subText = make("span", "agent-cli-sub-text", [modelLabel, cwdName].filter(Boolean).join(" · "));
      if (engine.agentCwd) subText.title = engine.agentCwd;
      const modePill = make("span", "agent-cli-mode", engine.agentWrite ? "Écriture" : "Lecture seule");
      modePill.dataset.mode = engine.agentWrite ? "write" : "read";
      subRow.append(subText, modePill);
    } else {
      const subText = make("span", "agent-cli-sub-text", info?.installed ? "Prêt à ajouter comme moteur." : "Prêt à installer en un clic.");
      if (info?.path) subText.title = info.path;
      subRow.append(subText);
    }
    text.append(titleRow, subRow);

    const topActions = make("div", "agent-cli-actions");
    const menuItems: HTMLButtonElement[] = [];

    // Row 2: micro-dot status strip on left + primary CTA (only if action needed) on right.
    const bottom = make("div", "agent-cli-bottom");
    const checks = make("div", "agent-cli-checks");
    const ctaWrap = make("div", "agent-cli-actions");

    if (info) {
      if (info.installed) {
        checks.append(
          dot("Installé", "ok"),
          dot(info.loggedIn ? "Connecté" : "Connexion requise", info.loggedIn ? "ok" : "warn"),
          dot(info.mcpConnected ? "MCP" : "MCP non branché", info.mcpConnected ? "ok" : "idle")
        );
      } else {
        checks.append(dot("Non installé", "warn"));
      }
    } else {
      checks.append(dot(cachedStatuses === undefined ? "Vérification…" : "App locale requise", "idle"));
    }

    const more = make("details", "agent-cli-more");
    if (canManage && info) {
      if (!info.installed) {
        const installBtn = btn("Installer", () => void runInstall(cli, info.label, false, checks, installBtn), "engine-new");
        ctaWrap.append(installBtn);
      } else {
        if (!info.loggedIn) {
          ctaWrap.append(btn("Se connecter", () => void runLogin(cli, info.label), "engine-new"));
        } else if (!info.mcpConnected) {
          const mcpBtn = btn("Brancher MCP", () => void runMcp(cli, info.label, mcpBtn), "engine-edit");
          ctaWrap.append(mcpBtn);
        } else if (!engine) {
          ctaWrap.append(btn("Ajouter comme moteur", () => void addAsEngine(cli), "engine-new"));
        }

        menuItems.push(btn("Mettre à jour", () => {
          more.open = false;
          void runInstall(cli, info.label, true, checks);
        }));
        if (info.loggedIn) {
          menuItems.push(btn("Reconnecter", () => {
            more.open = false;
            void runLogin(cli, info.label);
          }));
        }
        if (!info.loggedIn && !info.mcpConnected) {
          menuItems.push(btn("Brancher MCP", () => {
            more.open = false;
            void runMcp(cli, info.label);
          }));
        }
        if (info.loggedIn && !info.mcpConnected && !engine) {
          menuItems.push(btn("Ajouter comme moteur", () => {
            more.open = false;
            void addAsEngine(cli);
          }));
        }
      }
    }

    if (engine) {
      topActions.append(btn("Modifier", () => hooks.edit(engine), "engine-edit"));
      menuItems.push(btn("Supprimer", () => {
        more.open = false;
        hooks.remove(engine);
      }, "danger"));
    }

    if (menuItems.length) {
      const summary = make("summary", "agent-cli-more-btn", "⋯");
      summary.setAttribute("aria-label", "Plus d’actions");
      summary.title = "Plus d’actions";
      const menu = make("div", "agent-cli-menu");
      menu.append(...menuItems);
      more.append(summary, menu);
      document.addEventListener("click", event => {
        if (more.open && !more.contains(event.target as Node)) more.open = false;
      });
      topActions.append(more);
    }

    top.append(iconWrap, text, topActions);
    bottom.append(checks, ctaWrap);
    li.append(top, bottom);
    return li;
  }

  function paint(statuses: Map<AgentCli, AgentCliInfo>, host: HostConnection | undefined): void {
    const canManage = Boolean(host && host.version >= HOST_AGENT_SETUP);
    const cards: HTMLLIElement[] = [];
    const shownClis = new Set<AgentCli>();
    for (const engine of hooks.engines) {
      const cli = engine.agentCli ?? "claude";
      shownClis.add(cli);
      cards.push(buildCard(cli, engine, statuses, canManage));
    }
    for (const cli of ["claude", "codex", "agy"] as AgentCli[]) {
      if (!shownClis.has(cli) && statuses.has(cli)) {
        cards.push(buildCard(cli, undefined, statuses, canManage));
      }
    }
    list.replaceChildren(...cards);
  }

  async function refresh(force: boolean): Promise<void> {
    refreshBtn.disabled = true;
    try {
      const { statuses, host } = await fetchStatuses(force);
      if (wrap.isConnected) paint(statuses, host);
    } finally {
      refreshBtn.disabled = false;
    }
  }

  // Paint immediately from cache (0 ms), then refresh asynchronously if cache is cold/stale.
  paint(cachedStatuses ?? new Map(), cachedHost);
  if (!cachedStatuses || Date.now() - cachedAt >= CACHE_TTL) {
    void refresh(false);
  }

  wrap.append(head, list);
  return wrap;
}

export interface AgentCliPickerHandle {
  element: HTMLElement;
  setSelected(cli: AgentCli): void;
}

const AGENT_CLI_META: { cli: AgentCli; label: string; vendor: string }[] = [
  { cli: "claude", label: agentClis.claude, vendor: "Anthropic" },
  { cli: "codex", label: agentClis.codex, vendor: "OpenAI" },
  { cli: "agy", label: agentClis.agy, vendor: "Google" }
];

/**
 * Visual provider card grid used in « Nouveau moteur / Modifier → Un agent CLI »,
 * matching the API-key provider picker (.provider-picker / .provider-tile).
 */
export function renderAgentCliPicker(
  initial: AgentCli,
  onSelect: (cli: AgentCli) => void
): AgentCliPickerHandle {
  const wrap = make("div", "provider-picker-wrap wide");
  wrap.append(make("span", "provider-picker-label", "Fournisseur"));

  const grid = make("div", "provider-picker");
  grid.setAttribute("role", "radiogroup");
  grid.setAttribute("aria-label", "Fournisseur");

  const buttons = new Map<AgentCli, HTMLButtonElement>();
  const setSelected = (cli: AgentCli) => {
    for (const [key, button] of buttons) button.setAttribute("aria-checked", String(key === cli));
  };

  for (const item of AGENT_CLI_META) {
    const info = cachedStatuses?.get(item.cli);
    const btnEl = make("button", "provider-tile");
    btnEl.type = "button";
    btnEl.dataset.agentTile = item.cli;
    btnEl.setAttribute("role", "radio");
    btnEl.setAttribute("aria-checked", String(item.cli === initial));

    const icon = make("span", "provider-tile-icon");
    icon.append(cliIcon(item.cli));

    const text = make("span", "provider-tile-text");
    text.append(make("span", "provider-tile-name", item.label));
    if (info?.installed && info.loggedIn) {
      text.append(make("span", "provider-tile-ready", "prêt"));
    } else if (info?.installed) {
      text.append(make("span", "provider-tile-sub", "installé"));
    } else {
      text.append(make("span", "provider-tile-sub", item.vendor));
    }

    btnEl.append(icon, text);
    btnEl.addEventListener("click", () => {
      setSelected(item.cli);
      onSelect(item.cli);
    });
    buttons.set(item.cli, btnEl);
    grid.append(btnEl);
  }

  wrap.append(grid);
  return { element: wrap, setSelected };
}
