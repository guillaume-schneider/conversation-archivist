import "./engine-settings.css";
import { deleteEngine, engineRecords, listEngines, saveEngine } from "../../data/engines";
import { sites, type Site } from "../../data/consultations";
import { agentClis, capabilities, defaultUrls, directApis, engineKinds, implicitEngines, isDirectApi, relayEngine, type AgentCli, type Engine } from "../../engines/engine";
import { API_PROVIDERS, apiProviderById, apiProviderForUrl, type ApiProviderId } from "../../engines/api-providers";
import { engineKey, engineKeySource, forgetEngineKey, keyedEngines, keyedProviders, providerKeyForUrl, setEngineKey, setProviderKey } from "../../engines/keys";
import { costOf, monthOf, usageOf, type MonthUsage } from "../../data/engine-usage";
import { renderAgentCliGroup, renderAgentCliPicker } from "./agent-cli-setup";
import { loadAgentModels, peekAgentModels } from "./agent-session";
import { openDraft } from "./engines";
import { renderProviderKeysSection, renderProviderPicker, suggestedProviderEngineName } from "./provider-keys-ui";
import { engineGroup, engineIcon, groupTitles, strokeIcon, type EngineGroup } from "./who-answers";
import { providerStatusLabel, verifyProvider } from "./provider-status";
import { hasRelayPlugin } from "./relay";
import { showToast } from "./toast";

/**
 * « Moteurs » in the settings (docs/moteurs.md): what answers when Brinfolio asks an AI. Each
 * site's relay is there from the start and can be renamed; the person adds others for the same
 * site with a model and a power set once (« Opus · High sur Claude »), local models speaking the
 * OpenAI-compatible API, and APIs with a key (OpenAI-compatible ones, Anthropic's). A key is typed
 * on each device and stays there (engines/keys.ts).
 */

/** What the form offers to make: the kinds, a local model, a local coding agent CLI, and an API. */
type Genre = "relay" | "local" | "agent" | "api" | "anthropic";

function genreOf(engine: Engine | undefined): Genre {
  if (!engine || engine.kind === "relay") return "relay";
  if (engine.kind === "agent") return "agent";
  if (engine.kind === "anthropic") return "anthropic";
  return engine.usesKey ? "api" : "local";
}

const genreUrls: Record<Exclude<Genre, "relay" | "agent">, string> = { local: defaultUrls.local, api: defaultUrls.openai, anthropic: defaultUrls.anthropic };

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

/** « Claude · Opus 5.5 · puissance High », « http://localhost:11434/v1 · qwen3:4b · 8 192 tokens »: its group says the rest. */
export function engineDetail(engine: Engine): string {
  if (engine.kind === "agent") {
    const cliLabel = engine.agentCli ? agentClis[engine.agentCli] : "Agent CLI";
    return [
      cliLabel === engine.name ? "" : cliLabel,
      engine.model ?? "modèle par défaut",
      engine.agentWrite ? "écriture autorisée" : "lecture seule",
      engine.agentCwd ?? ""
    ].filter(Boolean).join(" · ");
  }
  return [
    // « Claude » for the relay named Claude would say it twice.
    engine.site ? (sites[engine.site] === engine.name ? "" : sites[engine.site]) : engine.url,
    engine.model ?? "modèle par défaut",
    engine.power ? "puissance " + engine.power : "",
    engine.contextTokens ? engine.contextTokens.toLocaleString("fr-FR") + " tokens" : ""
  ].filter(Boolean).join(" · ");
}

/** Its tags: what the line would not say at a glance (where it answers, its key). */
function engineTags(engine: Engine, keyed: Set<string>, providers: Set<ApiProviderId>, builtIn: boolean): [string, string][] {
  const tags: [string, string][] = [];
  if (builtIn) tags.push(["intégré", "quiet"]);
  else if (engineGroup(engine) === "api") tags.push([engineKinds[engine.kind], "quiet"]);
  if (engine.usesKey) {
    const source = engineKeySource(engine, keyed, providers);
    const provider = apiProviderForUrl(engine.url);
    if (source === "engine") tags.push(["clé sur cet appareil", "ok"]);
    else if (source === "provider" && provider) tags.push(["clé partagée (" + provider.label + ")", "ok"]);
    else tags.push(["clé à saisir sur cet appareil", "warn"]);
  }
  if (engine.kind !== "relay" && engine.kind !== "agent") tags.push(capabilities(engine).leavesDevice ? ["hors de cette machine", "away"] : ["sur cette machine", "ok"]);
  return tags;
}

/** What each group is, and what to add to an empty one. */
const groupNotes: Record<EngineGroup, { empty: string; add: string; genre: Genre }> = {
  site: { empty: "", add: "Ajouter un site", genre: "relay" },
  local: { empty: "Aucun modèle sur cette machine. Ollama, LM Studio ou llama.cpp en font tourner un : rien ne sort de l’ordinateur.", add: "Ajouter un modèle local", genre: "local" },
  agent: { empty: "Aucun agent CLI. Claude Code, Codex CLI ou Antigravity CLI répondent avec votre abonnement CLI, en lecture seule par défaut.", add: "Ajouter un agent CLI", genre: "agent" },
  api: { empty: "Aucune API. Avec votre clé : Anthropic, OpenAI, Mistral, OpenRouter… Les tokens sont comptés.", add: "Ajouter une API", genre: "anthropic" }
};

/** The kinds the form offers, as simple tiles: protocol details are inferred from the provider. */
const genreTiles: { genre: Exclude<Genre, "anthropic">; title: string; text: string; icon: () => Element }[] = [
  { genre: "relay", title: "Un site", text: "Claude, ChatGPT, Gemini… avec votre compte", icon: () => strokeIcon("site", 20) },
  { genre: "local", title: "Un modèle local", text: "Ollama, LM Studio… sur cette machine", icon: () => strokeIcon("local", 20) },
  { genre: "agent", title: "Un agent CLI", text: "Claude Code, Codex CLI, Antigravity CLI… sur cette machine", icon: () => strokeIcon("agent", 20) },
  { genre: "api", title: "Une clé d’API", text: "Anthropic, OpenAI, Mistral, OpenRouter…", icon: () => strokeIcon("api", 20) }
];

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
  const [engines, records, keyed, providerKeys] = await Promise.all([
    listEngines(),
    engineRecords(),
    keyedEngines(),
    keyedProviders()
  ]);
  const implicit = new Map(implicitEngines().map(engine => [engine.id, engine]));
  const renamed = new Set(records.filter(record => !record.deleted && implicit.has(record.id)).map(record => record.id));
  const status = make("p", "settings-hint engine-status");
  status.setAttribute("role", "status");
  const redraw = async (message = "") => {
    await renderEngineSettings(card, changed);
    card.querySelector(".engine-status")!.textContent = message;
    if (message) showToast(message, { doc: card.ownerDocument });
    changed();
  };

  const item = async (engine: Engine) => {
    const row = make("li", "engine-item");
    const icon = make("span", "engine-icon");
    icon.dataset.group = engineGroup(engine);
    icon.append(engineIcon(engine, 18));
    const text = make("div", "engine-text");
    const head = make("div", "engine-head");
    head.append(make("span", "engine-name", engine.name));
    if (engine.kind === "relay" && engine.site) head.append(providerStatusLabel(engine.site));
    for (const [label, tone] of engineTags(engine, keyed, providerKeys, implicit.has(engine.id) && !renamed.has(engine.id))) {
      const tag = make("span", "engine-tag", label);
      tag.dataset.tone = tone;
      head.append(tag);
    }
    text.append(head, make("small", "engine-detail", engineDetail(engine)));
    // What it used, on this device: what the API counted.
    if (engine.usesKey) text.append(make("small", "engine-usage", usageText(await usageOf(engine.id).catch(() => []), engine)));
    const actions = make("div", "engine-actions");
    actions.append(button("Modifier", () => edit(engine), "engine-edit"));
    if (implicit.has(engine.id)) {
      if (renamed.has(engine.id)) actions.append(button("Rétablir", () => void deleteEngine(engine.id).then(() => redraw("« " + implicit.get(engine.id)!.name + " » rétabli.")), "engine-quiet"));
    } else {
      actions.append(button("Supprimer", () => void (async () => {
        if (!confirm("Supprimer le moteur « " + engine.name + " » ? Les réponses qu’il a écrites gardent son nom.")) return;
        await deleteEngine(engine.id);
        await forgetEngineKey(engine.id);
        await redraw("« " + engine.name + " » supprimé.");
      })(), "engine-quiet engine-delete"));
    }
    row.append(icon, text, actions);
    return row;
  };

  const removeEngine = (engine: Engine) => void (async () => {
    if (!confirm("Supprimer le moteur « " + engine.name + " » ? Les réponses qu’il a écrites gardent son nom.")) return;
    await deleteEngine(engine.id);
    await forgetEngineKey(engine.id);
    await redraw("« " + engine.name + " » supprimé.");
  })();

  const relayAvailable = hasRelayPlugin();
  const groups: HTMLElement[] = [];
  for (const group of ["site", "local", "agent", "api"] as EngineGroup[]) {
    const members = engines.filter(engine => engineGroup(engine) === group);
    if (group === "site" && !relayAvailable && !members.length) continue;
    if (group === "agent") {
      groups.push(renderAgentCliGroup({
        engines: members,
        edit: engine => edit(engine),
        remove: removeEngine,
        redraw
      }));
      continue;
    }
    const title = make("h4", "pane-sub engine-group-title", groupTitles[group]);
    title.id = "engine-group-" + group;
    if (members.length) title.append(make("span", "pane-count", String(members.length)));
    const list = make("ul", "engine-list");
    list.setAttribute("aria-labelledby", title.id);
    list.dataset.group = group;
    for (const engine of members) list.append(await item(engine));
    if (!members.length) {
      const empty = make("li", "engine-empty");
      empty.append(make("p", "", groupNotes[group].empty), button(groupNotes[group].add, () => edit(undefined, groupNotes[group].genre), "engine-edit engine-empty-add"));
      list.append(empty);
    }
    groups.push(title, list);
  }

  const bar = make("div", "engine-bar");
  const barActions = make("div", "engine-bar-actions");
  if (relayAvailable) {
    const checkConnections = button("Vérifier toutes les connexions", () => void (async () => {
      checkConnections.disabled = true;
      status.textContent = "Vérification des sites via le relais…";
      showToast("Vérification des sites via le relais…", { tone: "info", doc: card.ownerDocument });
      try {
        await Promise.all((Object.keys(sites) as Site[]).map(verifyProvider));
        status.textContent = "Vérification terminée. Les statuts des sites ont été actualisés.";
        showToast("Vérification terminée. Les statuts des sites ont été actualisés.", { tone: "ok", doc: card.ownerDocument });
      } finally { checkConnections.disabled = false; }
    })(), "engine-edit");
    barActions.append(checkConnections);
  }
  barActions.append(button("Nouveau moteur", () => edit(undefined), "engine-new"));
  bar.append(make("p", "engine-count", engines.length + (engines.length > 1 ? " moteurs" : " moteur")), barActions);
  const keyNote = make("p", "engine-keynote");
  keyNote.append(strokeIcon("api", 15), "Une clé d’API reste sur l’appareil où vous la saisissez : elle n’est ni sauvegardée, ni synchronisée, ni exportée.");
  const providerSection = renderProviderKeysSection(providerKeys, redraw);
  card.replaceChildren(bar, status, ...groups, ...(providerSection ? [providerSection] : []), keyNote);

  /** The form, in place of the list: a new engine, or one to change. */
  function edit(engine: Engine | undefined, preset?: Genre) {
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
    const allowRelay = relayAvailable || engine?.kind === "relay";
    const kind = make("select");
    if (allowRelay) kind.add(new Option("Un site, par le relais", "relay"));
    kind.add(new Option("Un modèle local (Ollama, LM Studio… compatible OpenAI)", "local"));
    kind.add(new Option("Un agent CLI (Claude Code, Codex CLI, Antigravity CLI…)", "agent"));
    kind.add(new Option("Une API compatible OpenAI, avec une clé (OpenAI, Mistral, OpenRouter…)", "api"));
    kind.add(new Option("L’API d’Anthropic, avec une clé", "anthropic"));
    kind.value = engine ? genreOf(engine) : preset ?? (allowRelay ? "relay" : "local");
    kind.disabled = !!engine;
    // The kinds as tiles; the list behind them, kept for the form's reading.
    const tiles = make("div", "engine-genres");
    tiles.setAttribute("role", "radiogroup");
    tiles.setAttribute("aria-label", "Genre");
    const visibleTiles = allowRelay ? genreTiles : genreTiles.filter(each => each.genre !== "relay");
    const radios = visibleTiles.map(({ genre: value, title, text, icon }) => {
      const tile = make("label", "engine-genre");
      const radio = make("input");
      radio.type = "radio";
      radio.name = "engine-genre";
      radio.value = value;
      radio.disabled = !!engine;
      radio.addEventListener("change", () => {
        kind.value = value;
        shape();
      });
      const words = make("span", "engine-genre-text");
      words.append(make("b", "", title), make("small", "", text));
      tile.append(radio, icon(), words);
      tiles.append(tile);
      return radio;
    });
    const genre = (): Genre => kind.value as Genre;
    const isApi = () => genre() === "api" || genre() === "anthropic";
    const needsKey = () => isApi();
    const nameInput = input(engine?.name, "Opus · High sur Claude");
    let lastAutoName = "";
    const site = make("select");
    for (const [key, label] of Object.entries(sites)) site.add(new Option(label, key));
    site.value = engine?.site ?? "claude";
    site.disabled = !!fixedSite;
    const url = input(engine?.url ?? defaultUrls.local, defaultUrls.local);
    url.maxLength = 300;
    const providerSelect = make("select");
    for (const spec of API_PROVIDERS) providerSelect.add(new Option(spec.label, spec.id));
    providerSelect.add(new Option("Autre (adresse personnalisée)", "custom"));
    const initialProvider = (): ApiProviderId | "custom" => {
      if (engine?.kind === "anthropic") return "anthropic";
      const matched = apiProviderForUrl(engine?.url ?? defaultUrls.openai);
      return matched ? matched.id : (engine ? "custom" : "openai");
    };
    let selectedProvider: ApiProviderId | "custom" = initialProvider();
    providerSelect.value = selectedProvider;
    const providerField = field("Fournisseur", providerSelect);
    providerField.hidden = true;
    const stored = !!engine && keyed.has(engine.id);
    let overrideKeyOpen = stored;
    const key = make("input");
    key.type = "password";
    key.autocomplete = "off";
    key.spellcheck = false;
    key.maxLength = 500;
    let forget = false;
    const forgetButton = button("Oublier la clé de cet appareil", () => {
      forget = true;
      forgetButton.hidden = true;
      key.placeholder = "Oubliée à l’enregistrement";
    }, "engine-forget");
    forgetButton.hidden = !stored;
    const sharedBanner = make("div", "engine-shared-banner wide");
    const sharedBannerText = make("span");
    const sharedToggle = make("button", "engine-shared-toggle", "Utiliser une autre clé pour ce moteur");
    sharedToggle.type = "button";
    sharedBanner.append(sharedBannerText, sharedToggle);
    const shareCheckWrap = make("label", "engine-share-check wide");
    const shareCheck = make("input");
    shareCheck.type = "checkbox";
    shareCheck.checked = true;
    const shareCheckText = make("span");
    shareCheckWrap.append(shareCheck, shareCheckText);
    const keyField = field("Clé d’API", key);
    const advanced = make("details", "engine-advanced wide");
    const advancedSummary = make("summary", "engine-advanced-summary", "Options avancées");
    const advancedGrid = make("div", "engine-advanced-grid");
    const urlField = field("Adresse", url);
    const resolvedKind = (): "openai" | "anthropic" => {
      if (genre() === "anthropic") return "anthropic";
      return apiProviderById(selectedProvider)?.kind ?? "openai";
    };
    const updateKeyArea = () => {
      if (!isApi()) {
        sharedBanner.hidden = true;
        shareCheckWrap.hidden = true;
        return;
      }
      const spec = selectedProvider === "custom" ? undefined : apiProviderById(selectedProvider);
      const hasShared = !!spec && providerKeys.has(spec.id);
      const showSharedBanner = hasShared && !stored && !overrideKeyOpen;
      sharedBanner.hidden = !showSharedBanner;
      if (showSharedBanner && spec) {
        sharedBannerText.textContent = "Clé partagée " + spec.label + " enregistrée sur cet appareil.";
      }
      keyField.hidden = showSharedBanner;
      key.placeholder = stored
        ? "Enregistrée sur cet appareil : laissez vide pour la garder"
        : (spec?.placeholder ?? "Collée ici, gardée sur cet appareil seulement");
      const canShare = !!spec && !stored && !keyField.hidden;
      shareCheckWrap.hidden = !canShare;
      if (spec) {
        shareCheckText.textContent = "Partager cette clé avec tous les moteurs " + spec.label + " sur cet appareil";
      }
      forgetButton.hidden = !stored || forget;
    };
    sharedToggle.addEventListener("click", () => {
      overrideKeyOpen = true;
      shareCheck.checked = false;
      updateKeyArea();
      key.focus();
    });
    const applyProvider = (id: ApiProviderId | "custom", fromUser = false) => {
      selectedProvider = id;
      providerSelect.value = id;
      picker.setSelected(id);
      const spec = id === "custom" ? undefined : apiProviderById(id);
      if (spec) {
        url.value = spec.defaultUrl;
        if (fromUser && !engine && (!nameInput.value.trim() || nameInput.value === lastAutoName)) {
          lastAutoName = suggestedProviderEngineName(spec.id);
          nameInput.value = lastAutoName;
        }
      } else if (id === "custom") {
        advanced.open = true;
      }
      if (!stored) overrideKeyOpen = false;
      shareCheck.checked = !!spec && !stored;
      if (spec) model.placeholder = "Ex. modèle " + spec.label;
      updateKeyArea();
    };
    const picker = renderProviderPicker(providerKeys, selectedProvider, id => applyProvider(id, true));
    providerSelect.addEventListener("change", () => {
      const value = providerSelect.value as ApiProviderId | "custom";
      applyProvider(value, true);
    });
    url.addEventListener("input", () => {
      const spec = apiProviderForUrl(url.value.trim());
      selectedProvider = spec ? spec.id : "custom";
      providerSelect.value = selectedProvider;
      picker.setSelected(selectedProvider);
      updateKeyArea();
    });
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
    const localFields = [field("Taille de contexte (tokens)", tokens)];
    const agentCliSelect = make("select");
    for (const [cli, label] of Object.entries(agentClis)) agentCliSelect.add(new Option(label, cli));
    agentCliSelect.value = engine?.agentCli ?? "claude";
    const agentCliField = field("Agent CLI", agentCliSelect);
    agentCliField.hidden = true;
    const applyAgentCli = (cli: AgentCli, fromUser = false) => {
      agentCliSelect.value = cli;
      agentPicker.setSelected(cli);
      if (fromUser && !engine && (!nameInput.value.trim() || nameInput.value === lastAutoName)) {
        lastAutoName = agentClis[cli];
        nameInput.value = lastAutoName;
      }
      if (fromUser) loadAgentChips(false);
    };
    const agentPicker = renderAgentCliPicker(agentCliSelect.value as AgentCli, cli => applyAgentCli(cli, true));
    const agentCwdInput = input(engine?.agentCwd ?? "", "Facultatif : ex. D:\\Projects\\mon-projet");
    agentCwdInput.maxLength = 400;
    const agentWriteWrap = make("label", "engine-share-check wide");
    const agentWriteInput = make("input");
    agentWriteInput.type = "checkbox";
    agentWriteInput.checked = engine?.agentWrite === true;
    agentWriteWrap.append(agentWriteInput, make("span", "", "Autoriser l’agent à modifier les fichiers du dossier (sinon lecture seule / plan)"));
    const agentFields = [agentPicker.element, field("Dossier de travail (facultatif)", agentCwdInput), agentWriteWrap];
    agentCliSelect.addEventListener("change", () => applyAgentCli(agentCliSelect.value as AgentCli, true));
    const modelChips = make("div", "engine-model-chips wide");
    modelChips.setAttribute("role", "group");
    modelChips.setAttribute("aria-label", "Modèles disponibles");
    const paintModelChips = (items: { label: string; detail?: string }[]) => {
      modelChips.replaceChildren();
      if (!items.length) return;
      const cur = model.value.trim().toLowerCase();
      const def = make("button", "engine-model-chip", "Par défaut");
      def.type = "button";
      def.setAttribute("aria-pressed", String(!cur));
      def.addEventListener("click", () => {
        model.value = "";
        syncChipSelection();
      });
      modelChips.append(def);
      for (const item of items.slice(0, 24)) {
        const chip = make("button", "engine-model-chip", item.label);
        chip.type = "button";
        chip.dataset.modelLabel = item.label;
        if (item.detail) chip.title = item.detail;
        chip.setAttribute("aria-pressed", String(cur === item.label.toLowerCase()));
        chip.addEventListener("click", () => {
          model.value = item.label;
          syncChipSelection();
        });
        modelChips.append(chip);
      }
    };
    const syncChipSelection = () => {
      const cur = model.value.trim().toLowerCase();
      for (const chip of modelChips.querySelectorAll<HTMLButtonElement>(".engine-model-chip")) {
        const label = chip.dataset.modelLabel;
        chip.setAttribute("aria-pressed", String(label ? label.toLowerCase() === cur : !cur));
      }
    };
    model.addEventListener("input", syncChipSelection);
    let agentModelSeq = 0;
    const loadAgentChips = (force = false) => {
      if (genre() !== "agent") return;
      const cli = agentCliSelect.value as AgentCli;
      const seq = ++agentModelSeq;
      const cached = !force ? peekAgentModels(cli, model.value.trim() || undefined) : undefined;
      if (cached) {
        models.replaceChildren(...cached.choices.models.map(item => new Option(item.detail ?? "", item.label)));
        paintModelChips(cached.choices.models);
        if (!cached.stale) return;
      } else {
        note.textContent = "Chargement des modèles…";
      }
      void loadAgentModels(cli, { force, ...(model.value.trim() ? { currentModel: model.value.trim() } : {}) }).then(choices => {
        if (seq !== agentModelSeq || !form.isConnected || genre() !== "agent") return;
        models.replaceChildren(...choices.models.map(item => new Option(item.detail ?? "", item.label)));
        paintModelChips(choices.models);
        note.textContent = "";
      }).catch(() => {
        if (seq === agentModelSeq) note.textContent = "";
      });
    };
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
    const priceInField = field("Prix en entrée ($ par million de tokens)", priceIn);
    const priceOutField = field("Prix en sortie ($ par million de tokens)", priceOut);
    const capField = field("Plafond par mois (tokens)", cap);
    const keyFields = [sharedBanner, keyField, shareCheckWrap, forgetButton];
    /** The engine as the form now says it, for reading its models. */
    const draft = (): Engine => {
      if (genre() === "relay") return relayEngine(site.value as Site);
      if (genre() === "agent") return {
        id: engine?.id ?? "draft",
        name: nameInput.value || "Cet agent",
        kind: "agent",
        agentCli: agentCliSelect.value as AgentCli,
        ...(agentCwdInput.value.trim() ? { agentCwd: agentCwdInput.value.trim() } : {}),
        ...(agentWriteInput.checked ? { agentWrite: true as const } : {})
      };
      return {
        id: engine?.id ?? "draft", name: nameInput.value || "Ce moteur", kind: resolvedKind(),
        url: url.value.trim().replace(/\/$/, ""), ...(needsKey() ? { usesKey: true as const } : {})
      };
    };
    /** The key typed, the engine's own kept here, or the shared provider key for this URL. */
    const typedKey = async () =>
      key.value.trim() ||
      (engine && !forget ? await engineKey(engine.id) : undefined) ||
      await providerKeyForUrl(url.value.trim());
    const placeholders: Record<Genre, [string, string]> = {
      relay: ["Opus · High sur Claude", "Par défaut : celui du site"],
      local: ["Qwen3 4B local", "Le nom du modèle, par exemple qwen3:4b"],
      agent: ["Claude Code, Codex CLI, Antigravity CLI…", "Par défaut : celui de l’agent (ex. Sonnet, Gemini Neon)"],
      api: ["Claude API, Mistral Large…", "Le nom du modèle : « Lire les modèles du moteur » les propose"],
      anthropic: ["Claude API", "Le nom du modèle : « Lire les modèles du moteur » les propose"]
    };
    const shape = () => {
      const isAgent = genre() === "agent";
      const local = genre() !== "relay" && !isAgent;
      const api = isApi();
      const tileGenre: Exclude<Genre, "anthropic"> = api ? "api" : genre() as Exclude<Genre, "anthropic">;
      if (genre() === "anthropic") {
        selectedProvider = "anthropic";
        providerSelect.value = "anthropic";
        picker.setSelected("anthropic");
      }
      if (isAgent && !engine && (!nameInput.value.trim() || nameInput.value === lastAutoName)) {
        lastAutoName = agentClis[agentCliSelect.value as AgentCli];
        nameInput.value = lastAutoName;
      }
      for (const radio of radios) {
        radio.checked = radio.value === tileGenre;
        radio.closest("label")!.hidden = !!engine && !radio.checked;
      }
      for (const each of relayFields) each.hidden = genre() !== "relay";
      for (const each of localFields) each.hidden = genre() !== "local";
      for (const each of agentFields) each.hidden = !isAgent;
      picker.element.hidden = !api;
      urlField.hidden = !local;
      advanced.hidden = !local;
      priceInField.hidden = !api;
      priceOutField.hidden = !api;
      capField.hidden = !api;
      if (genre() === "local") advanced.open = true;
      else if (api && selectedProvider === "custom") advanced.open = true;
      else advanced.open = false;
      for (const each of keyFields) each.hidden = !api;
      // A new engine's address follows its kind or selected provider.
      if (!engine && local) {
        if (genre() === "local") url.value = defaultUrls.local;
        else {
          const spec = selectedProvider === "custom" ? undefined : apiProviderById(selectedProvider);
          if (spec) url.value = spec.defaultUrl;
        }
      }
      url.placeholder = local ? genreUrls[genre() as Exclude<Genre, "relay" | "agent">] : "";
      [nameInput.placeholder, model.placeholder] = placeholders[genre()];
      read.textContent = isAgent ? "Actualiser les modèles" : local ? "Lire les modèles du moteur" : "Lire les modèles du site";
      models.replaceChildren();
      powers.replaceChildren();
      modelChips.replaceChildren();
      note.textContent = "";
      updateKeyArea();
      if (isAgent) loadAgentChips(false);
    };
    let reading: ReturnType<typeof openDraft> | undefined;
    const read = button("", () => {
      if (genre() === "agent") {
        loadAgentChips(true);
        return;
      }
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
        paintModelChips(choices.models);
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
    cancel.className = "engine-quiet";
    const save = make("button", "engine-save", engine ? "Enregistrer" : "Créer");
    save.type = "submit";
    form.addEventListener("submit", event => {
      event.preventDefault();
      // Asked at once, while the click still counts as the person's: the browser asks them.
      const asked = needsKey() ? allow(url.value) : Promise.resolve(true);
      void (async () => {
        try {
          const isAgent = genre() === "agent";
          const local = genre() !== "relay" && !isAgent;
          const size = Number.parseInt(tokens.value, 10);
          const saved = await saveEngine({
            ...(engine ? { id: engine.id } : {}),
            name: nameInput.value,
            ...(isAgent ? {
              kind: "agent" as const,
              agentCli: agentCliSelect.value as AgentCli,
              ...(agentCwdInput.value.trim() ? { agentCwd: agentCwdInput.value.trim() } : {}),
              ...(agentWriteInput.checked ? { agentWrite: true as const } : {})
            } : local ? { kind: resolvedKind(), url: url.value.trim(), ...(needsKey() ? { usesKey: true as const } : {}) }
              : { kind: "relay" as const, site: site.value as Site }),
            ...(model.value.trim() ? { model: model.value } : {}),
            ...(genre() === "relay" && power.value.trim() ? { power: power.value } : {}),
            ...(local && size > 0 ? { contextTokens: size } : {}),
            ...(needsKey() && priceIn.value !== "" && priceOut.value !== "" ? { prices: { input: Number(priceIn.value), output: Number(priceOut.value) } } : {}),
            ...(needsKey() && Number.parseInt(cap.value, 10) > 0 ? { monthlyTokens: Number.parseInt(cap.value, 10) } : {})
          });
          const sharedSpec = apiProviderForUrl(url.value.trim());
          let savedShared = false;
          if (needsKey()) {
            if (key.value.trim()) {
              if (sharedSpec && shareCheck.checked && !stored) {
                await setProviderKey(sharedSpec.id, key.value);
                savedShared = true;
              } else {
                await setEngineKey(saved.id, key.value);
              }
            } else if (forget) {
              await forgetEngineKey(saved.id);
            }
          }
          await reading?.close().catch(() => {});
          const granted = await asked;
          const hasEffectiveKey = !needsKey() || !!key.value.trim() || (stored && !forget) || savedShared || (!!sharedSpec && providerKeys.has(sharedSpec.id));
          await redraw("« " + saved.name + " » enregistré." + (!hasEffectiveKey ? " Sa clé reste à saisir." : "") +
            (needsKey() && !isDirectApi(url.value.trim()) ? " Cette adresse sera jointe par la base centrale (version 5 au moins), qui recevra la clé à chaque demande." : "") +
            (granted ? "" : " Sans l’accès à " + (URL.parse(url.value.trim())?.host ?? "ce service") + ", il ne répondra que s’il accepte les demandes des extensions."));
        } catch (error) {
          note.textContent = error instanceof Error ? error.message : String(error);
        }
      })();
    });
    const title = make("h4", "engine-form-title", engine ? "Modifier « " + engine.name + " »" : "Nouveau moteur");
    const actions = make("div", "engine-form-actions");
    actions.append(cancel, save);
    const genreField = field("Genre", kind);
    genreField.hidden = true;
    const wide = (node: HTMLElement) => { node.classList.add("wide"); return node; };
    read.className = "engine-read";
    const reading_ = make("div", "engine-reading wide");
    reading_.append(read, note);
    const fields = make("div", "engine-fields");
    advancedGrid.append(wide(urlField), priceInField, priceOutField, capField);
    advanced.append(advancedSummary, advancedGrid);
    fields.append(picker.element, providerField, agentFields[0]!, agentCliField, wide(field("Nom", nameInput)), wide(relayFields[0]!), wide(agentFields[1]!), agentFields[2]!, sharedBanner, wide(keyField), shareCheckWrap, wide(forgetButton),
      field("Modèle", model), relayFields[1]!, localFields[0]!, modelChips, reading_, advanced);
    form.append(title, genreField, tiles, fields, models, powers, actions);
    card.replaceChildren(form);
    shape();
    nameInput.focus();
  }
}
