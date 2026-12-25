import type { Engine } from "../../engines/engine";
import { knownChoices } from "./site-models";
import "./engine-search.css";
import { choiceLabel, engineGroup, engineIcon, engineSub, groupTitles, recentChoices, strokeIcon, type EngineGroup, type WhoChoice } from "./who-answers";

/**
 * « ＋ Ajouter », on the first question's page: the moteurs to ask, as many as there are. A search
 * field first, then the recent choices (a moteur with its model and power, in one click), then every
 * moteur by where it answers; the search also finds the models known here. Arrows and Enter.
 */

const order: EngineGroup[] = ["site", "local", "agent", "api"];

/** « Opus · Haute » for a site set with a model, « claude.ai · votre compte » for a site as it is. */
export function engineLine(engine: Engine): string {
  if (engine.kind === "relay") {
    const set = [engine.model, engine.power].filter(Boolean).join(" · ");
    if (set) return set;
  }
  return engineSub(engine);
}

/** The models known for a moteur on this device, without asking it: a site's as last read, a moteur's own. */
export function knownModels(engine: Engine): string[] {
  const read = engine.kind === "relay" && engine.site ? knownChoices(engine.site)?.models.map(each => each.label) ?? [] : [];
  const recent = recentChoices().filter(each => each.engineId === engine.id).flatMap(each => each.model ? [each.model] : []);
  return [...new Set([...(engine.model ? [engine.model] : []), ...read, ...recent])];
}

/** To the moteurs' settings, where one is added: a model on this machine, an API with its key. */
export function addEngineLink(): HTMLAnchorElement {
  const link = document.createElement("a");
  link.className = "engine-add";
  link.href = "?settings#moteurs";
  link.textContent = "Ajouter un moteur…";
  link.title = "Un modèle sur cette machine, une API avec sa clé ou un site réglé d’avance";
  return link;
}

export interface EngineSearch {
  engines: Engine[];
  /** The models known on this device for a moteur, without asking it: a site's as last read. */
  known(engine: Engine): string[];
  choose(choice: WhoChoice): void;
  cancel(): void;
  /** At the foot: « Ajouter un moteur… ». */
  add: HTMLElement;
  title?: string;
  /** What Enter does, said at the foot: « ajouter » by default. */
  enter?: string;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

/** The words typed, marked where they are found. */
function marked(text: string, query: string): Node[] {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) return [document.createTextNode(text)];
  return [document.createTextNode(text.slice(0, at)), make("mark", "", text.slice(at, at + query.length)), document.createTextNode(text.slice(at + query.length))];
}

export function drawEngineSearch(box: HTMLElement, panel: EngineSearch): void {
  box.replaceChildren();
  const head = make("div", "engine-search-head");
  head.append(strokeIcon("search", 16));
  const input = make("input");
  input.type = "search";
  input.placeholder = "Rechercher un moteur, un modèle…";
  input.setAttribute("aria-label", panel.title ?? "Rechercher un moteur");
  input.autocomplete = "off";
  head.append(input);
  const list = make("div", "engine-search-list");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Moteurs");
  const foot = make("div", "engine-search-foot");
  const keys = make("span", "", "↑ ↓ pour parcourir, Entrée pour " + (panel.enter ?? "ajouter"));
  foot.append(keys, panel.add);
  box.append(head, list, foot);
  let rows: HTMLButtonElement[] = [];
  let active = 0;

  const highlight = () => {
    rows.forEach((row, index) => row.setAttribute("aria-selected", String(index === active)));
    rows[active]?.scrollIntoView?.({ block: "nearest" });
    if (rows[active]) input.setAttribute("aria-activedescendant", rows[active]!.id);
  };
  const row = (engine: Engine, name: Node[], line: Node[], choice: WhoChoice) => {
    const button = make("button", "engine-row");
    button.type = "button";
    button.id = "engine-row-" + rows.length;
    button.setAttribute("role", "option");
    button.dataset.engine = engine.id;
    const icon = make("span", "engine-row-icon");
    icon.append(engineIcon(engine, 18));
    const title = make("span", "engine-row-name");
    title.append(...name);
    const detail = make("span", "engine-row-line");
    detail.append(...line);
    button.append(icon, title, detail);
    button.addEventListener("click", () => panel.choose(choice));
    button.addEventListener("mousemove", () => {
      if (active === rows.indexOf(button)) return;
      active = rows.indexOf(button);
      highlight();
    });
    rows.push(button);
    list.append(button);
  };
  const title = (text: string, group?: EngineGroup) => {
    const label = make("div", "engine-search-group");
    if (group) label.append(strokeIcon(group, 12));
    label.append(text);
    list.append(label);
  };

  const fill = () => {
    const query = input.value.trim().toLowerCase();
    list.replaceChildren();
    rows = [];
    if (!query) {
      const recents = recentChoices().flatMap(choice => {
        const engine = panel.engines.find(each => each.id === choice.engineId);
        return engine ? [{ engine, choice }] : [];
      });
      if (recents.length) {
        title("Récents");
        for (const { engine, choice } of recents) {
          const label = choiceLabel(engine, choice).slice(engine.name.length).replace(/^ · /, "");
          row(engine, [document.createTextNode(engine.name)], [document.createTextNode(label || engineLine(engine))], choice);
        }
      }
    }
    for (const group of order) {
      const found: [Engine, Node[], Node[], WhoChoice][] = [];
      for (const engine of panel.engines.filter(each => engineGroup(each) === group)) {
        const line = engineLine(engine);
        if (!query || engine.name.toLowerCase().includes(query) || line.toLowerCase().includes(query)) {
          found.push([engine, marked(engine.name, query), marked(line, query), { engineId: engine.id }]);
          continue;
        }
        // A model of its, known here: that moteur on that model.
        for (const model of panel.known(engine).filter(each => each.toLowerCase().includes(query)).slice(0, 5))
          found.push([engine, [document.createTextNode(engine.name)], marked(model, query), { engineId: engine.id, model }]);
      }
      if (!found.length) continue;
      title(groupTitles[group], group);
      for (const each of found) row(...each);
    }
    if (!rows.length) list.append(make("p", "engine-search-empty", "Aucun moteur ne correspond. Un autre s’ajoute dans les paramètres."));
    active = 0;
    highlight();
  };

  input.addEventListener("input", fill);
  input.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!rows.length) return;
      active = (active + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
      highlight();
    } else if (event.key === "Enter") {
      event.preventDefault();
      rows[active]?.click();
    }
  });
  box.onkeydown = event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      panel.cancel();
    }
  };
  fill();
  input.focus();
}
