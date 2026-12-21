import "./engine-settings.css";
import { deleteEngine, engineRecords, listEngines, saveEngine } from "../../data/engines";
import { sites, type Site } from "../../data/consultations";
import { capabilities, defaultUrls, directApis, engineKinds, implicitEngines, isDirectApi, relayEngine, type Engine } from "../../engines/engine";
import { engineKey, forgetEngineKey, keyedEngines, setEngineKey } from "../../engines/keys";
import { costOf, monthOf, usageOf, type MonthUsage } from "../../data/engine-usage";
import { providerIcon } from "../../shared/provider-icons";
import { openDraft } from "./engines";

/**
 * « Moteurs » in the settings (docs/moteurs.md): what answers when Brinfolio asks an AI. Each
 * site's relay is there from the start and can be renamed; the person adds others for the same
 * site with a model and a power set once (« Opus · High sur Claude »), local models speaking the
 * OpenAI-compatible API, and APIs with a key (OpenAI-compatible ones, Anthropic's). A key is typed
 * on each device and stays there (engines/keys.ts).
 */

/** What the form offers to make: the kinds, a local model and an API both speaking OpenAI's. */
type Genre = "relay" | "local" | "api" | "anthropic";

function genreOf(engine: Engine | undefined): Genre {
  if (!engine || engine.kind === "relay") return "relay";
  if (engine.kind === "anthropic") return "anthropic";
  return engine.usesKey ? "api" : "local";
}

const genreUrls: Record<Exclude<Genre, "relay">, string> = { local: defaultUrls.local, api: defaultUrls.openai, anthropic: defaultUrls.anthropic };

/**
 * Lets the archives page call this API: the browser asks the person, once per service. Without
 * it, a service answers only if it accepts requests from other pages (CORS), as Anthropic's and
 * OpenAI's do. Must be called while the click still counts as the person's.
 */
function allow(address: string): Promise<boolean> {
  const origin = URL.parse(address.trim())?.origin;
  const permissions = globalThis.chrome?.permissions;
  // Only those the manifest may ask for (optional_host_permissions): the others go through the local program.
  if (!origin || !directApis.includes(origin) || !permissions?.request) return Promise.resolve(true);
  return permissions.request({ origins: [origin + "/*"] }).catch(() => false);
}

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
export function engineDetail(engine: Engine, keyed?: Set<string>): string {
  return [
    engineKinds[engine.kind],
    engine.site ? sites[engine.site] : engine.url,
    engine.model ?? "modèle par défaut",
    engine.power ? "puissance " + engine.power : "",
    engine.contextTokens ? engine.contextTokens.toLocaleString("fr-FR") + " tokens" : "",
    engine.usesKey && keyed ? (keyed.has(engine.id) ? "clé sur cet appareil" : "clé à saisir sur cet appareil") : "",
    engine.kind === "relay" ? "" : capabilities(engine).leavesDevice ? "hors de cette machine" : "sur cette machine"
  ].filter(Boolean).join(" · ");
}

const count = (n: number) => n.toLocaleString("fr-FR");

/** « décembre 2026 : 12 345 tokens, 4 réponses, ≈ 0,42 $, plafond 1 000 000 · novembre 2026 : … » (the last three months). */
export function usageText(months: [string, MonthUsage][], engine: Engine, now = new Date()): string {
  const current = monthOf(now);
  const shown = months.some(([month]) => month === current) ? months : [[current, { input: 0, output: 0, calls: 0 }] as [string, MonthUsage], ...months];
  return shown.slice(0, 3).map(([month, used]) => {
    const name = new Date(month + "-15T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    const cost = costOf(used, engine.prices);
    return name + " : " + count(used.input + used.output) + " tokens" + (used.calls ? ", " + count(used.calls) + (used.calls > 1 ? " réponses" : " réponse") : "") +
      (cost !== undefined ? ", ≈ " + cost.toLocaleString("fr-FR", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + " $" : "") +
      (month === current && engine.monthlyTokens ? ", plafond " + count(engine.monthlyTokens) : "");
  }).join(" · ");
}

export async function renderEngineSettings(card: HTMLElement, changed: () => void = () => {}): Promise<void> {
  const [engines, records, keyed] = await Promise.all([listEngines(), engineRecords(), keyedEngines()]);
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
    text.append(name, make("small", "engine-detail", engineDetail(engine, keyed)));
    // What it used, on this device: what the API counted.
    if (engine.usesKey) text.append(make("small", "engine-usage", usageText(await usageOf(engine.id).catch(() => []), engine)));
    const actions = make("div", "engine-actions");
    actions.append(button("Modifier", () => edit(engine)));
    if (implicit.has(engine.id)) {
      if (renamed.has(engine.id)) actions.append(button("Rétablir", () => void deleteEngine(engine.id).then(() => redraw("« " + implicit.get(engine.id)!.name + " » rétabli."))));
    } else {
      actions.append(button("Supprimer", () => void (async () => {
        if (!confirm("Supprimer le moteur « " + engine.name + " » ? Les réponses qu’il a écrites gardent son nom.")) return;
        await deleteEngine(engine.id);
        await forgetEngineKey(engine.id);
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
      "Créez-en un pour fixer un modèle et une puissance, par exemple « Opus · High sur Claude », pour un modèle installé sur cet ordinateur (Ollama, LM Studio…), " +
      "ou pour une API avec votre clé (Anthropic, OpenAI, Mistral, OpenRouter…). Une clé reste sur l’appareil où vous la saisissez : elle n’est ni sauvegardée ni synchronisée."),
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
    kind.add(new Option("Un modèle local (Ollama, LM Studio… compatible OpenAI)", "local"));
    kind.add(new Option("Une API compatible OpenAI, avec une clé (OpenAI, Mistral, OpenRouter…)", "api"));
    kind.add(new Option("L’API d’Anthropic, avec une clé", "anthropic"));
    kind.value = genreOf(engine);
    kind.disabled = !!engine;
    const genre = () => kind.value as Genre;
    const needsKey = () => genre() === "api" || genre() === "anthropic";
    const nameInput = input(engine?.name, "Opus · High sur Claude");
    const site = make("select");
    for (const [key, label] of Object.entries(sites)) site.add(new Option(label, key));
    site.value = engine?.site ?? "claude";
    site.disabled = !!fixedSite;
    const url = input(engine?.url ?? defaultUrls.local, defaultUrls.local);
    url.maxLength = 300;
    const key = make("input");
    key.type = "password";
    key.autocomplete = "off";
    key.spellcheck = false;
    key.maxLength = 500;
    const stored = !!engine && keyed.has(engine.id);
    key.placeholder = stored ? "Enregistrée sur cet appareil : laissez vide pour la garder" : "Collée ici, gardée sur cet appareil seulement";
    let forget = false;
    const forgetButton = button("Oublier la clé de cet appareil", () => {
      forget = true;
      forgetButton.hidden = true;
      key.placeholder = "Oubliée à l’enregistrement";
    }, "engine-forget");
    forgetButton.hidden = !stored;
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
    const number = (value: number | undefined, placeholder: string, step: string) => {
      const node = make("input");
      node.type = "number";
      node.min = "0";
      node.step = step;
      node.value = value === undefined ? "" : String(value);
      node.placeholder = placeholder;
      return node;
    };
    const priceIn = number(engine?.prices?.input, "Par exemple 3", "any");
    const priceOut = number(engine?.prices?.output, "Par exemple 15", "any");
    const cap = number(engine?.monthlyTokens, "Aucun", "100000");
    const keyFields = [field("Clé d’API", key), forgetButton, field("Prix en entrée ($ par million de tokens)", priceIn),
      field("Prix en sortie ($ par million de tokens)", priceOut), field("Plafond par mois (tokens)", cap)];
    /** The engine as the form now says it, for reading its models. */
    const draft = (): Engine => genre() === "relay" ? relayEngine(site.value as Site) : {
      id: engine?.id ?? "draft", name: nameInput.value || "Ce moteur", kind: genre() === "anthropic" ? "anthropic" : "openai",
      url: url.value.trim().replace(/\/$/, ""), ...(needsKey() ? { usesKey: true as const } : {})
    };
    /** The key typed, or else the one kept here. */
    const typedKey = async () => key.value.trim() || (engine && !forget ? await engineKey(engine.id) : undefined);
    const placeholders: Record<Genre, [string, string]> = {
      relay: ["Opus · High sur Claude", "Par défaut : celui du site"],
      local: ["Qwen3 4B local", "Le nom du modèle, par exemple qwen3:4b"],
      api: ["Mistral Large perso", "Le nom du modèle, par exemple mistral-large-latest"],
      anthropic: ["Claude par l’API", "Le nom du modèle : « Lire les modèles du moteur » les propose"]
    };
    const shape = () => {
      const local = genre() !== "relay";
      for (const each of relayFields) each.hidden = local;
      for (const each of localFields) each.hidden = !local;
      for (const each of keyFields) each.hidden = !needsKey() || (each === forgetButton && (!stored || forget));
      // A new engine's address follows its kind, unless the person wrote another one.
      if (!engine && local && (!url.value.trim() || Object.values(genreUrls).includes(url.value.trim() as never))) url.value = genreUrls[genre() as Exclude<Genre, "relay">];
      url.placeholder = local ? genreUrls[genre() as Exclude<Genre, "relay">] : "";
      [nameInput.placeholder, model.placeholder] = placeholders[genre()];
      read.textContent = local ? "Lire les modèles du moteur" : "Lire les modèles du site";
      models.replaceChildren();
      powers.replaceChildren();
      note.textContent = "";
    };
    let reading: ReturnType<typeof openDraft> | undefined;
    const read = button("", () => {
      const asked = needsKey() ? allow(url.value) : Promise.resolve(true);
      void (async () => {
      read.disabled = true;
      const local = genre() !== "relay";
      note.textContent = local ? "Lecture des modèles de " + url.value + "…" : "Lecture des modèles de " + sites[site.value as Site] + "… une fenêtre du site s’ouvre en arrière-plan.";
      try {
        await asked;
        reading = openDraft(draft(), typedKey);
        const choices = await reading.models();
        models.replaceChildren(...choices.models.map(item => new Option(item.detail ?? "", item.label)));
        powers.replaceChildren(...(choices.power?.levels ?? []).map(item => new Option(item.detail ?? "", item.label)));
        note.textContent = choices.models.length
          ? choices.models.length + " modèles proposés" + (choices.power?.levels.length ? ", " + choices.power.levels.length + " puissances" : "") + " : choisissez-les dans les champs."
          : local ? "Aucun modèle proposé par ce moteur." : "Aucun modèle lu sur le site. Vous pouvez écrire son nom tel que le site l’affiche.";
      } catch (error) {
        note.textContent = "Modèles illisibles : " + (error instanceof Error ? error.message : String(error));
      } finally {
        await reading?.close().catch(() => {});
        reading = undefined;
        read.disabled = false;
      }
      })();
    });
    kind.addEventListener("change", shape);
    const cancel = button("Annuler", () => void (async () => {
      await reading?.close().catch(() => {});
      await redraw();
    })());
    const save = make("button", "", engine ? "Enregistrer" : "Créer");
    save.type = "submit";
    form.addEventListener("submit", event => {
      event.preventDefault();
      // Asked at once, while the click still counts as the person's: the browser asks them.
      const asked = needsKey() ? allow(url.value) : Promise.resolve(true);
      void (async () => {
        try {
          const local = genre() !== "relay";
          const size = Number.parseInt(tokens.value, 10);
          const saved = await saveEngine({
            ...(engine ? { id: engine.id } : {}),
            name: nameInput.value,
            ...(local ? { kind: genre() === "anthropic" ? "anthropic" as const : "openai" as const, url: url.value.trim(), ...(needsKey() ? { usesKey: true as const } : {}) }
              : { kind: "relay" as const, site: site.value as Site }),
            ...(model.value.trim() ? { model: model.value } : {}),
            ...(!local && power.value.trim() ? { power: power.value } : {}),
            ...(local && size > 0 ? { contextTokens: size } : {}),
            ...(needsKey() && priceIn.value !== "" && priceOut.value !== "" ? { prices: { input: Number(priceIn.value), output: Number(priceOut.value) } } : {}),
            ...(needsKey() && Number.parseInt(cap.value, 10) > 0 ? { monthlyTokens: Number.parseInt(cap.value, 10) } : {})
          });
          if (needsKey()) {
            if (key.value.trim()) await setEngineKey(saved.id, key.value);
            else if (forget) await forgetEngineKey(saved.id);
          }
          await reading?.close().catch(() => {});
          const granted = await asked;
          await redraw("« " + saved.name + " » enregistré." + (needsKey() && !key.value.trim() && (!stored || forget) ? " Sa clé reste à saisir." : "") +
            (needsKey() && genre() === "api" && !isDirectApi(url.value.trim()) ? " Cette adresse sera jointe par la base centrale (version 5 au moins), qui recevra la clé à chaque demande." : "") +
            (granted ? "" : " Sans l’accès à " + (URL.parse(url.value.trim())?.host ?? "ce service") + ", il ne répondra que s’il accepte les demandes des extensions."));
        } catch (error) {
          note.textContent = error instanceof Error ? error.message : String(error);
        }
      })();
    });
    const title = make("h4", "engine-form-title", engine ? "Modifier « " + engine.name + " »" : "Nouveau moteur");
    const actions = make("div", "editor-actions");
    actions.append(cancel, save);
    form.append(title, field("Genre", kind), field("Nom", nameInput), relayFields[0]!, localFields[0]!, keyFields[0]!, keyFields[1]!, field("Modèle", model),
      relayFields[1]!, localFields[1]!, ...keyFields.slice(2), read, note, models, powers, actions);
    card.replaceChildren(form);
    shape();
    nameInput.focus();
  }
}
