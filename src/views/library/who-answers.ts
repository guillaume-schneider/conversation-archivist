import { isLocalUrl, type Engine } from "../../engines/engine";

/**
 * « Qui répond », in a conversation held here: a panel in two columns opened from the moteur's chip.
 * The recent choices on top; the moteurs on the left, grouped by where they answer; on the right,
 * the chosen one's model and power, and what will leave with the next question. Nothing changes
 * until « Utiliser ». A site's models come from its last reading (site-models.ts).
 */

export interface WhoChoice {
  engineId: string;
  model?: string;
  /** A site's power level. */
  power?: string;
}

export type EngineGroup = "local" | "api" | "site";

const groupTitles: Record<EngineGroup, string> = { local: "Sur cette machine", api: "Avec une clé d’API", site: "Sur vos comptes" };
const siteHosts: Record<string, string> = { claude: "claude.ai", chatgpt: "chatgpt.com", gemini: "gemini.google.com" };

export function engineGroup(engine: Engine): EngineGroup {
  if (engine.kind === "relay") return "site";
  return engine.kind === "openai" && isLocalUrl(engine.url) ? "local" : "api";
}

/** The colour of its dot: where the message goes, at a glance (relay.css, data-tone). */
export function engineTone(engine: Engine): string {
  return engine.kind === "relay" ? engine.site ?? "site" : engineGroup(engine);
}

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).host : "";
  } catch {
    return url ?? "";
  }
}

function engineSub(engine: Engine): string {
  const group = engineGroup(engine);
  if (group === "site") return (siteHosts[engine.site ?? ""] ?? engine.site ?? "") + " · votre compte";
  if (group === "local") return (engine.model ? engine.model + " · " : "") + "rien ne sort";
  return hostOf(engine.url) + (engine.usesKey ? " · clé" : "");
}

function engineWhere(engine: Engine): string {
  const group = engineGroup(engine);
  if (group === "site") return "Répond dans sa propre conversation sur " + (siteHosts[engine.site ?? ""] ?? engine.site) + ", ouverte en arrière-plan.";
  if (group === "local") return "Répond sur cet ordinateur, à " + hostOf(engine.url) + ". Rien ne quitte la machine.";
  return "Répond par " + hostOf(engine.url) + (engine.usesKey ? ", avec votre clé. Les tokens sont comptés." : ".");
}

/** « Gemini · Aide au quotidien · Moyen »: the moteur, its model and power, as chosen or as its card says. */
export function choiceLabel(engine: Engine, choice: Omit<WhoChoice, "engineId">): string {
  const model = choice.model ?? engine.model;
  const power = engine.kind === "relay" ? choice.power ?? engine.power : undefined;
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
  /** Below the moteurs: « Répondre plutôt sur … » for a suite not started. */
  extra?: HTMLElement;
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
  let once = panel.once;
  const loaded = new Map<string, { label: string; detail?: string }[] | Error>();
  let reading = false;
  let drawn = 0;

  const engineOf = () => panel.engines.find(each => each.id === draft.engineId) ?? panel.engines[0];
  const pickEngine = (engine: Engine, choice: WhoChoice = { engineId: engine.id }) => {
    draft.engineId = engine.id;
    if (choice.model) draft.model = choice.model;
    else delete draft.model;
    if (choice.power) draft.power = choice.power;
    else delete draft.power;
    draw();
  };
  const radio = (label: string, detail: string | undefined, checked: boolean, kind: string, choose: () => void) => {
    const button = make("button", "who-option");
    button.type = "button";
    button.dataset.kind = kind;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(checked));
    button.append(make("span", "who-option-name", label));
    if (detail) button.append(make("span", "who-option-detail", detail));
    button.addEventListener("click", choose);
    return button;
  };

  const draw = (): void => {
    const turn = ++drawn;
    const engine = engineOf();
    box.replaceChildren();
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
        const chip = make("button", "who-recent", choiceLabel(each, choice));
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
    for (const group of ["local", "api", "site"] as EngineGroup[]) {
      const members = panel.engines.filter(each => engineGroup(each) === group);
      if (!members.length) continue;
      list.append(make("span", "who-label", groupTitles[group]));
      for (const each of members) {
        const button = radio(each.name, engineSub(each), each.id === engine.id, "engine", () => { if (each.id !== draft.engineId) pickEngine(each); });
        button.dataset.tone = engineTone(each);
        list.append(button);
      }
    }
    if (panel.extra) list.append(panel.extra);

    // The chosen one: its model, its power, what will leave.
    const side = make("div", "who-side");
    const head = make("div", "who-head");
    head.append(make("h3", "", engine.name), make("p", "who-where", engineWhere(engine)));
    side.append(head);

    const models = make("div", "who-models");
    models.setAttribute("role", "radiogroup");
    models.setAttribute("aria-label", "Modèle");
    const modelHead = make("div", "who-row");
    modelHead.append(make("span", "who-label", "Modèle"));
    side.append(modelHead, models);
    const model = draft.model ?? engine.model;
    const chooseModel = (label: string | undefined) => {
      if (!label || label === engine.model) delete draft.model;
      else draft.model = label;
      draw();
    };

    if (engine.kind === "relay") {
      const menu = panel.siteMenu(engine);
      const reread = make("button", "who-link", reading ? "Lecture sur le site…" : menu ? "Relire sur le site" : "Lire les modèles sur le site");
      reread.type = "button";
      reread.dataset.kind = "reread";
      reread.disabled = reading;
      reread.addEventListener("click", () => {
        reading = true;
        draw();
        void panel.reread(engine).catch(error => {
          loaded.set("reread:" + engine.id, error instanceof Error ? error : new Error(String(error)));
        }).finally(() => {
          reading = false;
          if (box.isConnected) draw();
        });
      });
      const note = make("span", "who-note", menu ? ago(menu.readAt) + " · " : "");
      note.append(reread);
      modelHead.append(note);
      const failed = loaded.get("reread:" + engine.id);
      if (failed instanceof Error) side.insertBefore(make("p", "who-note failed", "Modèles illisibles : " + failed.message.replace(/\.$/, "") + "."), models);
      if (!menu) models.append(make("p", "who-note", "Les modèles de " + engine.name + " n’ont pas encore été lus sur cet appareil."));
      else {
        models.append(radio("Celui du site", menu.current, !model, "model", () => chooseModel(undefined)),
          ...menu.models.map(each => radio(each.label, each.detail, each.label === model, "model", () => chooseModel(each.label))));
        if (menu.power?.levels.length) {
          const power = draft.power ?? engine.power;
          const levels = make("div", "who-levels");
          levels.setAttribute("role", "radiogroup");
          levels.setAttribute("aria-label", "Puissance");
          const chosen = menu.power.levels.find(each => each.label === power);
          const level = (label: string, value: string | undefined) => {
            const button = make("button", "who-level", label);
            button.type = "button";
            button.dataset.kind = "level";
            button.setAttribute("role", "radio");
            button.setAttribute("aria-checked", String(value === power || (!value && !power)));
            button.addEventListener("click", () => {
              if (!value || value === engine.power) delete draft.power;
              else draft.power = value;
              draw();
            });
            return button;
          };
          levels.append(level("Du site", undefined), ...menu.power.levels.map(each => level(each.label, each.label)));
          side.append(make("span", "who-label", "Puissance"), levels,
            make("span", "who-note", chosen?.detail ?? (power ? "" : menu.power.current ? "Celle réglée sur le site : " + menu.power.current + "." : "Celle réglée sur le site.")));
        }
      }
    } else {
      const found = loaded.get(engine.id);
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
    }

    const sends = make("div", "who-sends");
    sends.append(make("span", "who-note", "…"));
    side.append(sends);
    void panel.preview(engine, draft).then(preview => {
      if (turn !== drawn || !preview) {
        if (turn === drawn) sends.remove();
        return;
      }
      const text = make("p");
      text.append(make("strong", "", preview.title), " " + preview.text);
      sends.classList.toggle("warn", !!preview.warn);
      sends.replaceChildren(text);
    }, () => sends.remove());

    body.append(list, side);
    box.append(body);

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
    const use = make("button", "who-use", "Utiliser " + choiceLabel(engine, draft));
    use.type = "button";
    use.dataset.kind = "use";
    use.addEventListener("click", () => panel.use({ ...draft, engineId: engine.id }, once));
    actions.append(cancel, use);
    foot.append(label, actions);
    box.append(foot);
  };

  box.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      panel.cancel();
    }
  };
  draw();
  box.querySelector<HTMLElement>('.who-engines [aria-checked="true"]')?.focus();
}
