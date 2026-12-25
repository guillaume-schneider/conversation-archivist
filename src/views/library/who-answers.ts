import { agentClis, apiPowers, isLocalUrl, type Engine } from "../../engines/engine";
import { providerIcon } from "../../shared/provider-icons";
import type { Provider } from "../../data/schema";
import { webSites, siteHomes, type Site } from "../../shared/web-providers";
import { drawContextTab, type ContextView, type WhoContext } from "./engine-context";
import { providerIndicator, providerStatusLabel } from "./provider-status";
import { availableAgentPowers, peekAgentModels } from "./agent-session";
import "./who-answers.css";

/**
 * « Qui répond », in a conversation held here: a panel in two columns opened from the moteur's chip.
 * The recent choices on top; the moteurs on the left, grouped by where they answer; on the right,
 * the chosen one's model and power, and what will leave with the next question. Nothing changes
 * until « Utiliser ». A site's models come from its last reading (site-models.ts).
 */

export interface WhoChoice {
  engineId: string;
  model?: string;
  /** A site's power level, or an API's (« Haute »). */
  power?: string;
  /** The blocks joined to the next message, by id (the « Contexte » tab). */
  context?: string[];
  /** Attached media ids excluded for this engine (all attached media are included by default). */
  excludedMedia?: string[];
}

export type EngineGroup = "local" | "agent" | "api" | "site";

export const groupTitles: Record<EngineGroup, string> = { local: "Sur cette machine", agent: "Agents CLI", api: "Avec une clé d’API", site: "Sur vos comptes" };
const siteHosts: Record<string, string> = Object.fromEntries(webSites.map(site => [site, new URL(siteHomes[site]).host]));

export function engineGroup(engine: Engine): EngineGroup {
  if (engine.kind === "relay") return "site";
  if (engine.kind === "agent") return "agent";
  return engine.kind === "openai" && isLocalUrl(engine.url) ? "local" : "api";
}

/** The colour of its dot: where the message goes, at a glance (relay.css, data-tone). */
export function engineTone(engine: Engine): string {
  return engine.kind === "relay" ? engine.site ?? "site" : engineGroup(engine);
}

/** Stroked icons, 24 units square, in the current colour. */
const strokes = {
  local: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  agent: '<path d="M4 7l5 5-5 5M12 18h8"/>',
  api: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l3 3M14 9l2 2"/>',
  site: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
  reread: '<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5"/>',
  sends: '<path d="M4 12h13M13 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  page: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  range: '<path d="M8 4H5v16h3M16 4h3v16h-3M9 12h6"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  stack: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  pick: '<rect x="3" y="4" width="7" height="7" rx="1.5"/><path d="M4.8 7.6l1.4 1.4 2.4-2.6M13 7.5h8M3 15h7v5H3zM13 17.5h8"/>',
  clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>'
};

function svg(markup: string): Element {
  // Markup written here, never from a page or a moteur.
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content.firstElementChild!;
}

export type StrokeName = keyof typeof strokes;

export function strokeIcon(name: StrokeName, size = 16): Element {
  return svg('<svg class="who-icon" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + strokes[name] + "</svg>");
}

/** A moteur at a glance: its site's or its service's logo, else a screen (this machine) or a key (an API). */
export function engineIcon(engine: Engine, size = 16): Element {
  const logo = (provider: Provider) => {
    const icon = svg(providerIcon(provider));
    icon.setAttribute("width", String(size));
    icon.setAttribute("height", String(size));
    return icon;
  };
  if (engine.kind === "relay" && engine.site) return providerIndicator(engine.site, logo(engine.site));
  if (engine.kind === "agent") return logo(engine.agentCli === "codex" ? "codex" : engine.agentCli === "agy" ? "gemini" : "claude-code");
  if (engine.kind === "anthropic") return logo("claude");
  if (engine.kind === "openai" && /(^|\.)openai\.com$/.test(hostOf(engine.url))) return logo("chatgpt");
  if (engine.kind === "openai" && /(^|\.)googleapis\.com$/.test(hostOf(engine.url))) return logo("gemini");
  return strokeIcon(engineGroup(engine) === "local" ? "local" : "api", size);
}

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).host : "";
  } catch {
    return url ?? "";
  }
}

export function engineSub(engine: Engine): string {
  const group = engineGroup(engine);
  if (group === "site") return (siteHosts[engine.site ?? ""] ?? engine.site ?? "") + " · votre compte";
  if (group === "agent") return (engine.agentCli ? agentClis[engine.agentCli] : "Agent CLI") + (engine.agentWrite ? " · écriture" : " · lecture seule");
  if (group === "local") return (engine.model ? engine.model + " · " : "") + "rien ne sort";
  return hostOf(engine.url) + (engine.usesKey ? " · clé" : "");
}

function engineWhere(engine: Engine): string {
  const group = engineGroup(engine);
  if (group === "site") return "Répond dans sa propre conversation sur " + (siteHosts[engine.site ?? ""] ?? engine.site) + ", ouverte en arrière-plan.";
  if (group === "agent") return "Exécute " + (engine.agentCli ? agentClis[engine.agentCli] : "l’agent CLI") + " en local (" + (engine.agentWrite ? "mode écriture" : "lecture seule / plan") + ").";
  if (group === "local") return "Répond sur cet ordinateur, à " + hostOf(engine.url) + ". Rien ne quitte la machine.";
  return "Répond par " + hostOf(engine.url) + (engine.usesKey ? ", avec votre clé. Les tokens sont comptés." : ".");
}

/** « Gemini · Aide au quotidien · Moyen »: the moteur, its model and power, as chosen or as its card says. */
export function choiceLabel(engine: Engine, choice: Omit<WhoChoice, "engineId">): string {
  const model = choice.model ?? engine.model;
  const power = choice.power ?? (engine.kind === "relay" ? engine.power : undefined);
  return [engine.name, model && model !== engine.name ? model : "", power ?? ""].filter(Boolean).join(" · ");
}

const RECENTS = "archivist.talk.recents";

/** The last choices a message went with, on this device, the latest first. */
export function recentChoices(): WhoChoice[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENTS) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((each): each is WhoChoice => typeof each?.engineId === "string").slice(0, 4) : [];
  } catch {
    return [];
  }
}

export function rememberRecent(choice: WhoChoice): void {
  const same = (each: WhoChoice) => each.engineId === choice.engineId && each.model === choice.model && each.power === choice.power;
  const kept: WhoChoice = { engineId: choice.engineId, ...(choice.model ? { model: choice.model } : {}), ...(choice.power ? { power: choice.power } : {}) };
  try {
    localStorage.setItem(RECENTS, JSON.stringify([kept, ...recentChoices().filter(each => !same(each))].slice(0, 4)));
  } catch {
    // Storage refused: no recents.
  }
}

/** What leaves with the next question to that moteur: said in the panel, and under the field. */
export interface WhoPreview {
  title: string;
  text: string;
  /** One line under the field, only when there is something to know before sending. */
  note?: string;
  /** Past what a site takes safely. */
  warn?: boolean;
  /** Exactly what is given back first, for « Voir ». */
  detail?: string;
}

export interface SiteMenu {
  current?: string;
  models: { label: string; detail?: string }[];
  power?: { current?: string; levels: { label: string; detail?: string }[] };
  readAt?: string;
}

export interface WhoPanel {
  engines: Engine[];
  choice: WhoChoice;
  once: boolean;
  /** A moteur without a site: the models it offers. */
  models(engine: Engine): Promise<{ label: string; detail?: string }[]>;
  /** A site: its menu as last read here. */
  siteMenu(engine: Engine): SiteMenu | undefined;
  /** A site: its menu read again, in its window. */
  reread(engine: Engine): Promise<void>;
  preview(engine: Engine, choice: WhoChoice): Promise<WhoPreview | undefined>;
  use(choice: WhoChoice, once: boolean): void;
  cancel(): void;
  /** Below the moteurs: « Répondre plutôt sur … » for a suite not started, « Diagnostiquer le site… ». */
  extra?: HTMLElement;
  /** A site: what the extension finds on its page, into a file. */
  diagnose?(engine: Engine): void;
  /** A site whose menu is read at once, in its open conversation. */
  readNow?: string;
  /**
   * The site whose own conversation this is: what its menu shows is what is set, so no « Celui du
   * site » nor « Du site », and no « Pour ce message seulement » (a choice stays on the site).
   */
  live?: string;
  /** A choice that holds until changed: no « Pour ce message seulement ». */
  noOnce?: boolean;
  /** At the foot, on the left: « Changer de moteur… », « Retirer »… */
  footLinks?: HTMLElement[];
  /** A second tab, « Contexte »: what the moteur has, and what to join to the next message. */
  context?: WhoContext;
  /** The tab shown first: « Contexte » for a moteur that comes into a dialogue begun. */
  startTab?: "model" | "context";
  /**
   * In two steps: « Modèle » first, its button leading on to « Contexte », where « Utiliser » is.
   * For a second voice of a moteur, which its model tells apart from the first.
   */
  guided?: boolean;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function ago(at: string | undefined): string {
  if (!at) return "";
  const days = Math.floor((Date.now() - Date.parse(at)) / 86_400_000);
  return days <= 0 ? "Lus aujourd’hui" : days === 1 ? "Lus hier" : "Lus il y a " + days + " jours";
}

/** Fills the panel, and keeps it up to date as the person picks; returns a way to redraw it. */
export function drawWho(box: HTMLElement, panel: WhoPanel): void {
  const draft: WhoChoice = { ...panel.choice };
  const joined = new Set(panel.context?.chosen ?? []);
  const excludedMedia = new Set(panel.context?.excludedMedia ?? []);
  /** « Modèle » or « Contexte »: kept as the panel is drawn again. */
  let tab: "model" | "context" = panel.context && panel.startTab === "context" ? "context" : "model";
  const views = new Map<string, Promise<ContextView | Error>>();
  let once = panel.once;
  const loaded = new Map<string, { label: string; detail?: string }[] | Error>();
  let reading = false;
  let drawn = 0;
  /** The moteur last shown: another one slides its card in. */
  let shown: string | undefined;
  /** Words that narrow a long list of models; cleared for another moteur. */
  let filter = "";

  const engineOf = () => panel.engines.find(each => each.id === draft.engineId) ?? panel.engines[0];
  const pickEngine = (engine: Engine, choice: WhoChoice = { engineId: engine.id }) => {
    draft.engineId = engine.id;
    if (choice.model) draft.model = choice.model;
    else delete draft.model;
    if (choice.power) draft.power = choice.power;
    else delete draft.power;
    draw();
  };
  const radio = (label: string, detail: string | undefined, checked: boolean, kind: string, choose: () => void, icon?: Element) => {
    const button = make("button", "who-option");
    button.type = "button";
    button.dataset.kind = kind;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(checked));
    if (icon) {
      const holder = make("span", "who-option-icon");
      holder.append(icon);
      button.append(holder);
      button.classList.add("with-icon");
    }
    button.append(make("span", "who-option-name", label));
    if (detail) button.append(make("span", "who-option-detail", detail));
    button.addEventListener("click", choose);
    return button;
  };

  /** The power: its levels side by side, « Du site » or « Par défaut » first, and what the chosen one does. */
  const powerSection = (levels: { label: string; detail?: string }[], first: string | undefined, unset: string, current?: string): HTMLElement[] => {
    const engine = engineOf()!;
    const power = draft.power ?? (engine.kind === "relay" ? engine.power : undefined) ?? (first ? undefined : current);
    const group = make("div", "who-levels");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", "Puissance");
    const level = (label: string, value: string | undefined) => {
      const button = make("button", "who-level", label);
      button.type = "button";
      button.dataset.kind = "level";
      button.setAttribute("role", "radio");
      button.setAttribute("aria-checked", String(value === power || (!value && !power)));
      button.addEventListener("click", () => {
        if (!value || (engine.kind === "relay" && value === engine.power)) delete draft.power;
        else draft.power = value;
        draw();
      });
      return button;
    };
    group.append(...(first ? [level(first, undefined)] : []), ...levels.map(each => level(each.label, each.label)));
    const chosen = levels.find(each => each.label === power);
    const section = make("div", "who-power");
    section.append(make("span", "who-label", "Puissance"), group, make("span", "who-note", chosen?.detail ?? (power ? "" : unset)));
    return [section];
  };

  /** « Diagnostiquer… »: the panel closes, the status line says how it goes. */
  const diagnoseButton = (engine: Engine, text: string, className: string) => {
    const button = make("button", className, text);
    button.type = "button";
    button.dataset.kind = "diagnose";
    button.title = "Note ce que l’extension trouve sur la page du site, dans un fichier de vos téléchargements, sans les mots de la conversation";
    button.addEventListener("click", () => panel.diagnose!(engine));
    return button;
  };

  /** The site's menu read again; said under « Modèle » if it could not be. */
  const readSite = (engine: Engine): void => {
    reading = true;
    loaded.delete("reread:" + engine.id);
    draw();
    void panel.reread(engine).catch(error => {
      loaded.set("reread:" + engine.id, error instanceof Error ? error : new Error(String(error)));
    }).finally(() => {
      reading = false;
      if (box.isConnected) draw();
    });
  };

  /** « Utiliser Ollama », and the blocks joined when there are any. */
  const useLabel = () => {
    const engine = engineOf();
    const name = engine ? choiceLabel(engine, draft) : "";
    return "Utiliser " + name + (joined.size ? " + " + joined.size + (joined.size > 1 ? " contextes" : " contexte") : "");
  };

  const draw = (): void => {
    const turn = ++drawn;
    const engine = engineOf();
    // The list stays where it was scrolled when a model or a level is picked.
    const scrolled = engine?.id === shown ? box.querySelector(".who-models")?.scrollTop ?? 0 : undefined;
    if (engine?.id !== shown) filter = "";
    box.replaceChildren();
    // One moteur alone: no column to choose it from, only its model and power.
    const single = panel.engines.length === 1 && !panel.extra;
    box.classList.toggle("single", single);
    if (!engine) {
      box.append(make("p", "who-empty", "Aucun moteur ne peut répondre ici : déclarez un modèle local ou une API dans Paramètres → Moteurs."));
      return;
    }

    // The recent choices, for one click.
    const recents = recentChoices().flatMap(choice => {
      const each = panel.engines.find(item => item.id === choice.engineId);
      return each ? [{ choice, engine: each }] : [];
    });
    if (recents.length) {
      const row = make("div", "who-recents");
      row.append(make("span", "who-label", "Récents"));
      for (const { choice, engine: each } of recents) {
        const chip = make("button", "who-recent");
        chip.append(engineIcon(each, 14), make("span", "", choiceLabel(each, choice)));
        chip.type = "button";
        chip.dataset.kind = "recent";
        chip.dataset.tone = engineTone(each);
        const on = choice.engineId === draft.engineId && choice.model === draft.model && choice.power === draft.power;
        chip.setAttribute("aria-pressed", String(on));
        chip.addEventListener("click", () => pickEngine(each, choice));
        row.append(chip);
      }
      box.append(row);
    }

    const body = make("div", "who-body");
    // The moteurs, by where they answer.
    const list = make("div", "who-engines");
    list.setAttribute("role", "radiogroup");
    list.setAttribute("aria-label", "Moteurs");
    for (const group of ["local", "agent", "api", "site"] as EngineGroup[]) {
      const members = panel.engines.filter(each => engineGroup(each) === group);
      if (!members.length) continue;
      const title = make("span", "who-label who-group");
      title.append(strokeIcon(group, 13), make("span", "", groupTitles[group]));
      list.append(title);
      for (const each of members) {
        const button = radio(each.name, engineSub(each), each.id === engine.id, "engine", () => { if (each.id !== draft.engineId) pickEngine(each); }, engineIcon(each, 18));
        button.dataset.tone = engineTone(each);
        list.append(button);
      }
    }
    if (panel.extra) list.append(panel.extra);
    if (engine.kind === "relay" && panel.diagnose) list.append(diagnoseButton(engine, "Diagnostiquer " + engine.name + "…", "diagnose"));

    // The chosen one: its model, its power, what will leave.
    const side = make("div", "who-side");
    if (shown !== undefined && shown !== engine.id) side.classList.add("who-enter");
    shown = engine.id;
    const head = make("div", "who-head");
    const badge = make("span", "who-badge");
    badge.dataset.tone = engineTone(engine);
    badge.append(engineIcon(engine, 22));
    const names = make("div");
    names.append(make("h3", "", engine.name), make("p", "who-where", engineWhere(engine)));
    if (engine.kind === "relay" && engine.site) names.append(providerStatusLabel(engine.site));
    head.append(badge, names);
    side.append(head);
    if (panel.context) {
      const tabs = make("div", "who-tabs");
      tabs.setAttribute("role", "tablist");
      const tabButton = (id: typeof tab, text: string) => {
        const button = make("button", "who-tab", text);
        button.type = "button";
        button.dataset.kind = "tab";
        button.dataset.tab = id;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", String(tab === id));
        button.tabIndex = tab === id ? 0 : -1;
        button.addEventListener("click", () => {
          if (tab === id) return;
          tab = id;
          draw();
          box.querySelector<HTMLElement>('.who-tab[aria-selected="true"]')?.focus();
        });
        return button;
      };
      const contextTab = tabButton("context", "Contexte");
      const count = make("span", "who-tab-count", joined.size ? "+" + joined.size : "");
      contextTab.append(count);
      tabs.append(tabButton("model", "Modèle"), contextTab);
      tabs.addEventListener("keydown", event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        tabs.querySelector<HTMLElement>('.who-tab[aria-selected="false"]')?.click();
      });
      side.append(tabs);
      if (tab === "context") {
        const pane = make("div", "who-context");
        pane.setAttribute("role", "tabpanel");
        pane.append(make("p", "who-note", "Lecture du contexte…"));
        side.append(pane);
        let view = views.get(engine.id);
        if (!view) {
          view = panel.context.load(engine).catch(error => error instanceof Error ? error : new Error(String(error)));
          views.set(engine.id, view);
        }
        void view.then(read => {
          if (turn !== drawn) return;
          if (read instanceof Error) {
            pane.replaceChildren(make("p", "who-note failed", "Contexte illisible : " + read.message.replace(/\.$/, "") + "."));
            return;
          }
          // What was chosen but is no longer offered (the moteur changed): dropped.
          for (const id of [...joined]) if (!read.offers.some(offer => offer.id === id)) joined.delete(id);
          const mediaIds = new Set((read.media ?? []).map(item => item.id));
          for (const id of [...excludedMedia]) if (!mediaIds.has(id)) excludedMedia.delete(id);
          count.textContent = joined.size ? "+" + joined.size : excludedMedia.size ? "·" : "";
          drawContextTab(pane, engine, read, joined, () => {
            count.textContent = joined.size ? "+" + joined.size : excludedMedia.size ? "·" : "";
            use.textContent = useLabel();
          }, excludedMedia);
          use.textContent = useLabel();
          // Guided, its second step: « ← Modèle » to go back.
          if (panel.guided && !use.parentElement?.querySelector(".who-back")) {
            const back = make("button", "who-cancel who-back", "← Modèle");
            back.type = "button";
            back.dataset.kind = "back";
            back.addEventListener("click", () => {
              tab = "model";
              draw();
            });
            use.before(back);
          }
        });
      }
    }

    // On « Contexte », the model's part is drawn aside, never shown.
    const modelSide = tab === "context" ? make("div") : side;
    const models = make("div", "who-models");
    models.setAttribute("role", "radiogroup");
    models.setAttribute("aria-label", "Modèle");
    const modelHead = make("div", "who-row");
    modelHead.append(make("span", "who-label", "Modèle"));
    modelSide.append(modelHead, models);
    const model = draft.model ?? engine.model;
    const chooseModel = (label: string | undefined) => {
      if (!label || label === engine.model) delete draft.model;
      else draft.model = label;
      draw();
    };

    if (engine.kind === "relay") {
      const menu = panel.siteMenu(engine);
      const reread = make("button", "who-link");
      reread.append(strokeIcon("reread", 12), make("span", "", reading ? "Lecture sur le site…" : menu ? "Relire sur le site" : "Lire les modèles sur le site"));
      reread.type = "button";
      reread.dataset.kind = "reread";
      reread.disabled = reading;
      reread.addEventListener("click", () => readSite(engine));
      const note = make("span", "who-note", menu ? ago(menu.readAt) + " · " : "");
      note.append(reread);
      modelHead.append(note);
      const failed = loaded.get("reread:" + engine.id);
      if (failed instanceof Error) {
        const line = make("p", "who-note failed who-failed", "Modèles illisibles : " + failed.message.replace(/\.$/, "") + ". ");
        if (panel.diagnose) line.append(diagnoseButton(engine, "Diagnostiquer le site", "who-link"));
        modelSide.insertBefore(line, models);
      }
      if (!menu) models.append(make("p", "who-note", reading ? "Lecture des modèles sur le site…" : "Les modèles de " + engine.name + " n’ont pas encore été lus sur cet appareil."));
      else {
        // On the site's own conversation, the model in use is checked, not « Celui du site ».
        const live = panel.live === engine.id;
        const shown = model ?? (live ? menu.current : undefined);
        models.append(...(live && menu.models.length ? [] : [radio("Celui du site", menu.current, !model, "model", () => chooseModel(undefined))]),
          ...menu.models.map(each => radio(each.label, each.detail, each.label === shown, "model", () => chooseModel(each.label))));
        if (menu.power?.levels.length) {
          const current = menu.power.current;
          modelSide.append(...powerSection(menu.power.levels, live ? undefined : "Du site", current ? "Celle réglée sur le site : " + current + "." : "Celle réglée sur le site.", current));
        }
      }
    } else {
      let found = loaded.get(engine.id);
      if (!found && engine.kind === "agent" && engine.agentCli) {
        const cached = peekAgentModels(engine.agentCli, engine.model);
        if (cached) {
          found = cached.choices.models;
          loaded.set(engine.id, found);
          if (cached.stale) {
            void panel.models(engine).then(list => {
              loaded.set(engine.id, list);
              if (box.isConnected && draft.engineId === engine.id) draw();
            }).catch(() => {});
          }
        }
      }
      if (!found) {
        models.append(make("p", "who-note", "Lecture des modèles de " + engine.name + "…"));
        void panel.models(engine).then(list => list, error => error instanceof Error ? error : new Error(String(error))).then(result => {
          loaded.set(engine.id, result);
          if (box.isConnected && draft.engineId === engine.id) draw();
        });
      } else if (found instanceof Error) {
        models.append(make("p", "who-note failed", "Modèles illisibles : " + found.message.replace(/\.$/, "") + "."));
      } else if (!found.length) {
        models.append(make("p", "who-note", "Le moteur n’annonce aucun modèle."));
      } else {
        modelHead.append(make("span", "who-note", found.length === 1 ? "1 modèle" : found.length + " modèles"));
        models.append(...found.map(each => radio(each.label, each.detail, each.label === model, "model", () => chooseModel(each.label))));
      }
      // How hard it thinks, sent with the question; filtered to the levels this model actually supports.
      const powers = engine.kind === "agent" && engine.agentCli
        ? (availableAgentPowers(engine.agentCli, model) ?? apiPowers(engine))
        : apiPowers(engine);
      if (draft.power && !powers.some(each => each.label === draft.power)) delete draft.power;
      if (powers.length) modelSide.append(...powerSection(powers, "Par défaut", "Celle du modèle, sans rien demander."));
    }

    const sends = make("div", "who-sends");
    sends.append(make("span", "who-note", "…"));
    modelSide.append(sends);
    void panel.preview(engine, draft).then(preview => {
      if (turn !== drawn || !preview) {
        if (turn === drawn) sends.remove();
        return;
      }
      const text = make("p");
      text.append(make("strong", "", preview.title), " " + preview.text);
      sends.classList.toggle("warn", !!preview.warn);
      sends.replaceChildren(strokeIcon(preview.warn ? "warn" : "sends"), text);
      // What leaves, in detail and with what may be joined: on « Contexte ».
      if (panel.context) {
        const more = make("button", "who-link who-sends-more", joined.size ? "Contexte : " + joined.size + (joined.size > 1 ? " blocs joints" : " bloc joint") + " →" : "Voir et choisir le contexte →");
        more.type = "button";
        more.dataset.kind = "to-context";
        more.addEventListener("click", () => {
          tab = "context";
          draw();
          box.querySelector<HTMLElement>('.who-tab[aria-selected="true"]')?.focus();
        });
        text.append(" ", more);
      }
    }, () => sends.remove());

    body.append(...(single ? [] : [list]), side);
    // A long list (a site's, a local server's): narrowed as one types, the chosen one in sight.
    const options = [...models.querySelectorAll<HTMLElement>('[data-kind="model"]')];
    if (options.length > 8) {
      const search = make("input", "who-filter");
      search.type = "search";
      search.placeholder = "Filtrer les " + options.length + " modèles";
      search.setAttribute("aria-label", "Filtrer les modèles");
      search.value = filter;
      const narrow = () => {
        const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
        for (const option of options) option.hidden = !words.every(word => (option.textContent ?? "").toLowerCase().includes(word));
      };
      search.addEventListener("input", () => {
        filter = search.value;
        narrow();
      });
      narrow();
      modelSide.insertBefore(search, models);
    }
    box.append(body);
    if (scrolled !== undefined) models.scrollTop = scrolled;
    else {
      const on = models.querySelector<HTMLElement>('[aria-checked="true"]');
      if (on) models.scrollTop = Math.max(0, on.getBoundingClientRect().top - models.getBoundingClientRect().top - 8);
    }

    // Once, or from now on; then « Utiliser ».
    const foot = make("div", "who-foot");
    const label = make("label", "who-once");
    const box2 = make("input");
    box2.type = "checkbox";
    box2.checked = once;
    box2.addEventListener("change", () => { once = box2.checked; });
    label.append(box2, " Pour ce message seulement");
    const actions = make("div", "who-actions");
    const cancel = make("button", "who-cancel", "Annuler");
    cancel.type = "button";
    cancel.addEventListener("click", () => panel.cancel());
    const use = make("button", "who-use", useLabel());
    use.type = "button";
    use.dataset.kind = "use";
    // Guided, the model's tab leads on: nothing is used before the context has been seen.
    const step = !!panel.guided && !!panel.context && tab === "model";
    if (step) use.textContent = "Suivant : Contexte →";
    use.addEventListener("click", () => {
      if (step) {
        tab = "context";
        draw();
        box.querySelector<HTMLElement>('.who-tab[aria-selected="true"]')?.focus();
        return;
      }
      panel.use({
        ...draft,
        engineId: engine.id,
        ...(panel.context ? { context: [...joined], ...(excludedMedia.size ? { excludedMedia: [...excludedMedia] } : {}) } : {})
      }, once);
    });
    actions.append(cancel, use);
    const links = make("div", "who-foot-links");
    if (!panel.live && !panel.noOnce) links.append(label);
    links.append(...(panel.footLinks ?? []));
    if (single && engine.kind === "relay" && panel.diagnose) links.append(diagnoseButton(engine, "Diagnostiquer " + engine.name + "…", "who-link who-diagnose diagnose"));
    foot.append(links, actions);
    box.append(foot);
  };

  box.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      panel.cancel();
    }
  };
  draw();
  const now = panel.engines.find(each => each.id === panel.readNow);
  if (now) readSite(now);
  box.querySelector<HTMLElement>('.who-engines [aria-checked="true"], .who-models [aria-checked="true"]')?.focus();
}
