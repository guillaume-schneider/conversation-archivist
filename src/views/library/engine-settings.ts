import "./engine-settings.css";
import { deleteEngine, engineRecords, listEngines, saveEngine } from "../../data/engines";
import { sites, type Site } from "../../data/consultations";
import { engineKinds, implicitEngines, relayEngine, type Engine } from "../../engines/engine";
import { providerIcon } from "../../shared/provider-icons";
import { openEngine } from "./engines";

/**
 * « Moteurs » in the settings (docs/moteurs.md): what answers when Brinfolio asks an AI. Each
 * site's relay is there from the start and can be renamed; the person adds others for the same
 * site with a model and a power set once (« Opus · High sur Claude »). Local models and API keys
 * come at later steps.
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
    engine.power ? "puissance " + engine.power : ""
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
      "Créez-en un pour fixer un modèle et une puissance, par exemple « Opus · High sur Claude ». Les modèles locaux et les clés d’API viendront ensuite."),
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
    const nameInput = make("input");
    nameInput.maxLength = 120;
    nameInput.required = true;
    nameInput.value = engine?.name ?? "";
    nameInput.placeholder = "Opus · High sur Claude";
    const site = make("select");
    for (const [key, label] of Object.entries(sites)) site.add(new Option(label, key));
    site.value = engine?.site ?? "claude";
    site.disabled = !!fixedSite;
    const models = make("datalist");
    models.id = "engine-models";
    const powers = make("datalist");
    powers.id = "engine-powers";
    const model = make("input");
    model.setAttribute("list", models.id);
    model.maxLength = 120;
    model.value = engine?.model ?? "";
    model.placeholder = "Par défaut : celui du site";
    const power = make("input");
    power.setAttribute("list", powers.id);
    power.maxLength = 120;
    power.value = engine?.power ?? "";
    power.placeholder = "Par défaut : celle du site";
    const note = make("p", "settings-hint engine-note");
    note.setAttribute("role", "status");
    let reading: ReturnType<typeof openEngine> | undefined;
    const read = button("Lire les modèles du site", () => void (async () => {
      read.disabled = true;
      note.textContent = "Lecture des modèles de " + sites[site.value as Site] + "… une fenêtre du site s’ouvre en arrière-plan.";
      reading = openEngine(relayEngine(site.value as Site));
      try {
        const choices = await reading.models();
        models.replaceChildren(...choices.models.map(item => new Option(item.detail ?? "", item.label)));
        powers.replaceChildren(...(choices.power?.levels ?? []).map(item => new Option(item.detail ?? "", item.label)));
        note.textContent = choices.models.length
          ? choices.models.length + " modèles proposés" + (choices.power?.levels.length ? ", " + choices.power.levels.length + " puissances" : "") + " : choisissez-les dans les champs."
          : "Aucun modèle lu sur le site. Vous pouvez écrire son nom tel que le site l’affiche.";
      } catch (error) {
        note.textContent = "Modèles illisibles : " + (error instanceof Error ? error.message : String(error));
      } finally {
        await reading.close().catch(() => {});
        reading = undefined;
        read.disabled = false;
      }
    })());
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
          const saved = await saveEngine({
            ...(engine ? { id: engine.id } : {}),
            name: nameInput.value, kind: "relay", site: site.value as Site,
            ...(model.value.trim() ? { model: model.value } : {}),
            ...(power.value.trim() ? { power: power.value } : {})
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
    form.append(title,
      field("Nom", nameInput),
      field("Site", site),
      field("Modèle", model),
      field("Puissance", power),
      read, note, models, powers, actions);
    card.replaceChildren(form);
    nameInput.focus();
  }
}
