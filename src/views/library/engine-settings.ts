import "./engine-settings.css";
import { deleteEngine, engineRecords, listEngines, saveEngine } from "../../data/engines";
import { sites, type Site } from "../../data/consultations";
import { capabilities, engineKinds, implicitEngines, relayEngine, type Engine } from "../../engines/engine";
import { providerIcon } from "../../shared/provider-icons";
import { openEngine } from "./engines";

/**
 * « Moteurs » in the settings (docs/moteurs.md): what answers when Brinfolio asks an AI. Each
 * site's relay is there from the start and can be renamed; the person adds others for the same
 * site with a model and a power set once (« Opus · High sur Claude »), and local models speaking the
 * OpenAI-compatible API. API keys come at a later step.
 */

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(text: string, onclick: () => void, className = ""): HTMLButtonElement {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onclick);
  return node;
}

/** « Relais · Claude · Opus 5.5 · puissance High » */
export function engineDetail(engine: Engine): string {
  return [
    engineKinds[engine.kind],
    engine.site ? sites[engine.site] : engine.url,
    engine.model ?? "modèle par défaut",
    engine.power ? "puissance " + engine.power : "",
    engine.contextTokens ? engine.contextTokens.toLocaleString("fr-FR") + " tokens" : "",
    engine.kind === "relay" ? "" : capabilities(engine).leavesDevice ? "hors de cette machine" : "sur cette machine"
  ].filter(Boolean).join(" · ");
}

export async function renderEngineSettings(card: HTMLElement, changed: () => void = () => {}): Promise<void> {
  const [engines, records] = await Promise.all([listEngines(), engineRecords()]);
  const implicit = new Map(implicitEngines().map(engine => [engine.id, engine]));
  const renamed = new Set(records.filter(record => !record.deleted && implicit.has(record.id)).map(record => record.id));
  const status = make("p", "settings-hint engine-status");
  status.setAttribute("role", "status");
  const redraw = async (message = "") => {
    await renderEngineSettings(card, changed);
    card.querySelector(".engine-status")!.textContent = message;
    changed();
  };

  const list = make("ul", "engine-list");
  list.setAttribute("aria-label", "Moteurs");
  for (const engine of engines) {
    const item = make("li", "engine-item");
    const name = make("span", "engine-name");
    if (engine.site) name.insertAdjacentHTML("beforeend", providerIcon(engine.site));
    name.append(engine.name);
    const text = make("div", "engine-text");
    text.append(name, make("small", "engine-detail", engineDetail(engine)));
    const actions = make("div", "engine-actions");
    actions.append(button("Modifier", () => edit(engine)));
    if (implicit.has(engine.id)) {
      if (renamed.has(engine.id)) actions.append(button("Rétablir", () => void deleteEngine(engine.id).then(() => redraw("« " + implicit.get(engine.id)!.name + " » rétabli."))));
    } else {
      actions.append(button("Supprimer", () => void (async () => {
        if (!confirm("Supprimer le moteur « " + engine.name + " » ? Les réponses qu’il a écrites gardent son nom.")) return;
        await deleteEngine(engine.id);
        await redraw("« " + engine.name + " » supprimé.");
      })()));
    }
    item.append(text, actions);
    list.append(item);
  }

  const add = button("Nouveau moteur", () => edit(undefined), "engine-add");
  card.replaceChildren(
    make("p", "settings-hint engine-intro",
      "Un moteur est ce qui répond quand Brinfolio pose une question. Aujourd’hui, ce sont les sites, par le relais et avec vos comptes. " +
      "Créez-en un pour fixer un modèle et une puissance, par exemple « Opus · High sur Claude », ou pour un modèle installé sur cet ordinateur (Ollama, LM Studio…). Les clés d’API viendront ensuite."),
    list, add, status);

  /** The form, in place of the list: a new engine, or one to change. */
  function edit(engine: Engine | undefined) {
    const fixedSite = engine && implicit.has(engine.id);
    const form = make("form", "engine-form");
    form.noValidate = true;
    const field = (label: string, input: HTMLElement) => {
      const wrap = make("label", "engine-field", label);
      wrap.append(input);
      return wrap;
    };
    const input = (value = "", placeholder = "", list = "") => {
      const node = make("input");
      node.maxLength = 120;
      node.value = value;
      node.placeholder = placeholder;
      if (list) node.setAttribute("list", list);
      return node;
    };
    const kind = make("select");
    kind.add(new Option("Un site, par le relais", "relay"));
    kind.add(new Option("Un modèle local (Ollama, LM Studio… compatible OpenAI)", "openai"));
    kind.value = engine?.kind ?? "relay";
    kind.disabled = !!engine;
    const nameInput = input(engine?.name, "Opus · High sur Claude");
    const site = make("select");
    for (const [key, label] of Object.entries(sites)) site.add(new Option(label, key));
    site.value = engine?.site ?? "claude";
    site.disabled = !!fixedSite;
    const url = input(engine?.url ?? "http://localhost:11434/v1", "http://localhost:11434/v1");
    url.maxLength = 300;
    const models = make("datalist");
    models.id = "engine-models";
    const powers = make("datalist");
    powers.id = "engine-powers";
    const model = input(engine?.model, "", models.id);
    const power = input(engine?.power, "Par défaut : celle du site", powers.id);
    const tokens = make("input");
    tokens.type = "number";
    tokens.min = "1";
    tokens.step = "1024";
    tokens.value = engine?.contextTokens ? String(engine.contextTokens) : "";
    tokens.placeholder = "Par exemple 8192";
    const note = make("p", "settings-hint engine-note");
    note.setAttribute("role", "status");
    const relayFields = [field("Site", site), field("Puissance", power)];
    const localFields = [field("Adresse", url), field("Taille de contexte (tokens)", tokens)];
    /** The engine as the form now says it, for reading its models. */
    const draft = (): Engine => kind.value === "openai"
      ? { id: "draft", name: nameInput.value || "Ce moteur", kind: "openai", url: url.value.trim().replace(/\/$/, "") }
      : relayEngine(site.value as Site);
    const shape = () => {
      const local = kind.value === "openai";
      for (const each of relayFields) each.hidden = local;
      for (const each of localFields) each.hidden = !local;
      nameInput.placeholder = local ? "Qwen3 4B local" : "Opus · High sur Claude";
      model.placeholder = local ? "Le nom du modèle, par exemple qwen3:4b" : "Par défaut : celui du site";
      read.textContent = local ? "Lire les modèles du moteur" : "Lire les modèles du site";
      models.replaceChildren();
      powers.replaceChildren();
      note.textContent = "";
    };
    let reading: ReturnType<typeof openEngine> | undefined;
    const read = button("", () => void (async () => {
      read.disabled = true;
      const local = kind.value === "openai";
      note.textContent = local ? "Lecture des modèles de " + url.value + "…" : "Lecture des modèles de " + sites[site.value as Site] + "… une fenêtre du site s’ouvre en arrière-plan.";
      try {
        reading = openEngine(draft());
        const choices = await reading.models();
        models.replaceChildren(...choices.models.map(item => new Option(item.detail ?? "", item.label)));
        powers.replaceChildren(...(choices.power?.levels ?? []).map(item => new Option(item.detail ?? "", item.label)));
        note.textContent = choices.models.length
          ? choices.models.length + " modèles proposés" + (choices.power?.levels.length ? ", " + choices.power.levels.length + " puissances" : "") + " : choisissez-les dans les champs."
          : local ? "Aucun modèle installé sur ce moteur." : "Aucun modèle lu sur le site. Vous pouvez écrire son nom tel que le site l’affiche.";
      } catch (error) {
        note.textContent = "Modèles illisibles : " + (error instanceof Error ? error.message : String(error));
      } finally {
        await reading?.close().catch(() => {});
        reading = undefined;
        read.disabled = false;
      }
    })());
    kind.addEventListener("change", shape);
    const cancel = button("Annuler", () => void (async () => {
      await reading?.close().catch(() => {});
      await redraw();
    })());
    const save = make("button", "", engine ? "Enregistrer" : "Créer");
    save.type = "submit";
    form.addEventListener("submit", event => {
      event.preventDefault();
      void (async () => {
        try {
          const local = kind.value === "openai";
          const size = Number.parseInt(tokens.value, 10);
          const saved = await saveEngine({
            ...(engine ? { id: engine.id } : {}),
            name: nameInput.value,
            ...(local ? { kind: "openai" as const, url: url.value.trim() } : { kind: "relay" as const, site: site.value as Site }),
            ...(model.value.trim() ? { model: model.value } : {}),
            ...(!local && power.value.trim() ? { power: power.value } : {}),
            ...(local && size > 0 ? { contextTokens: size } : {})
          });
          await reading?.close().catch(() => {});
          await redraw("« " + saved.name + " » enregistré.");
        } catch (error) {
          note.textContent = error instanceof Error ? error.message : String(error);
        }
      })();
    });
    const title = make("h4", "engine-form-title", engine ? "Modifier « " + engine.name + " »" : "Nouveau moteur");
    const actions = make("div", "editor-actions");
    actions.append(cancel, save);
    form.append(title, field("Genre", kind), field("Nom", nameInput), relayFields[0]!, localFields[0]!, field("Modèle", model),
      relayFields[1]!, localFields[1]!, read, note, models, powers, actions);
    card.replaceChildren(form);
    shape();
    nameInput.focus();
  }
}
