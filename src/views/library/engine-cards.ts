import type { Engine } from "../../engines/engine";
import { engineGroup, engineIcon, engineSub, groupTitles, strokeIcon, type EngineGroup } from "./who-answers";

/**
 * The moteurs offered on the pages that start a conversation or a consultation: grouped by where
 * they answer (your accounts, this machine, an API), each with its logo, its name and a line that
 * says what it is: the model and power it was set with, else where it answers.
 */

const order: EngineGroup[] = ["site", "local", "api"];

/** The moteurs in the order of their groups, each group kept in the given order. */
export function groupEngines(engines: Engine[]): [EngineGroup, Engine[]][] {
  return order.map(group => [group, engines.filter(engine => engineGroup(engine) === group)] as [EngineGroup, Engine[]])
    .filter(([, items]) => items.length);
}

/** « Opus · Haute » for a site set with a model, « claude.ai · votre compte » for a site as it is. */
export function engineLine(engine: Engine): string {
  if (engine.kind === "relay") {
    const set = [engine.model, engine.power].filter(Boolean).join(" · ");
    if (set) return set;
  }
  return engineSub(engine);
}

/** A group: its title (an icon and where they answer), then its cards. */
export function engineGroupBox(group: EngineGroup): { box: HTMLElement; items: HTMLElement } {
  const box = document.createElement("div");
  box.className = "engine-group";
  box.dataset.group = group;
  const title = document.createElement("div");
  title.className = "engine-group-title";
  title.append(strokeIcon(group, 13), groupTitles[group]);
  const items = document.createElement("div");
  items.className = "engine-group-items";
  box.append(title, items);
  return { box, items };
}

/** The inside of a card: logo, name, and its line. */
export function engineFace(engine: Engine): HTMLElement[] {
  const icon = document.createElement("span");
  icon.className = "engine-card-icon";
  icon.append(engineIcon(engine, 18));
  const text = document.createElement("span");
  text.className = "engine-card-text";
  const name = document.createElement("span");
  name.className = "engine-card-name";
  name.textContent = engine.name;
  const line = document.createElement("small");
  line.className = "engine-card-line";
  line.textContent = engineLine(engine);
  text.append(name, line);
  return [icon, text];
}

/** To the moteurs' settings, where one is added: a model on this machine, an API with its key. */
export function addEngineLink(): HTMLAnchorElement {
  const link = document.createElement("a");
  link.className = "engine-add";
  link.href = "?settings#moteurs";
  link.textContent = "Ajouter un moteur";
  link.title = "Un modèle sur cette machine, une API avec sa clé ou un site réglé d’avance";
  return link;
}
