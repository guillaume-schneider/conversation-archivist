import "./provider-keys-ui.css";
import { API_PROVIDERS, type ApiProviderId } from "../../engines/api-providers";
import { forgetProviderKey, setProviderKey } from "../../engines/keys";
import { providerIcon } from "../../shared/provider-icons";
import type { Provider } from "../../data/schema";

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function svg(markup: string, size: number): Element {
  const template = document.createElement("template");
  template.innerHTML = markup;
  const node = template.content.firstElementChild!;
  node.setAttribute("width", String(size));
  node.setAttribute("height", String(size));
  return node;
}

const brandMap: Partial<Record<ApiProviderId, Provider>> = {
  anthropic: "claude",
  openai: "chatgpt",
  mistral: "mistral",
  deepseek: "deepseek",
  gemini: "gemini"
};

const extraIcons: Partial<Record<ApiProviderId | "custom", string>> = {
  openrouter: '<svg class="provider-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 17h4l6-10h6M16 4l4 3-4 3M4 7h4l2 3.3M14 13.7l2 3.3h4M16 14l4 3-4 3"/></svg>',
  groq: '<svg class="provider-icon" viewBox="0 0 24 24" fill="none" stroke="#F55036" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2L4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5z"/></svg>',
  xai: '<svg class="provider-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M3.5 3h3.6l13.4 18h-3.6L3.5 3zm13.9 0h3.1l-6.4 8.2-1.8-2.4L17.4 3zM3.5 21l6.4-8.2 1.8 2.4L6.6 21H3.5z"/></svg>',
  custom: '<svg class="provider-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l3 3M14 9l2 2"/></svg>'
};

export function apiProviderIcon(id: ApiProviderId | "custom", size = 18): Element {
  const brand = id === "custom" ? undefined : brandMap[id];
  if (brand) return svg(providerIcon(brand), size);
  return svg(extraIcons[id] ?? extraIcons.custom!, size);
}

/** Suggested engine name when the user picks a provider in « Nouveau moteur ». */
export function suggestedProviderEngineName(id: ApiProviderId): string {
  const names: Record<ApiProviderId, string> = {
    anthropic: "Claude API",
    openai: "OpenAI API",
    mistral: "Mistral API",
    openrouter: "OpenRouter API",
    groq: "Groq API",
    deepseek: "DeepSeek API",
    xai: "Grok API",
    gemini: "Gemini API"
  };
  return names[id];
}

export interface ProviderPickerHandle {
  element: HTMLElement;
  setSelected(id: ApiProviderId | "custom"): void;
}

/**
 * 3-column visual provider tile grid used in « Nouveau moteur → Une clé d’API ». Replaces the
 * raw native <select> with branded cards showing which providers already have a shared key.
 */
export function renderProviderPicker(
  keyedProviders: ReadonlySet<ApiProviderId>,
  initial: ApiProviderId | "custom",
  onSelect: (id: ApiProviderId | "custom") => void
): ProviderPickerHandle {
  const wrap = make("div", "provider-picker-wrap wide");
  wrap.append(make("span", "provider-picker-label", "Fournisseur"));

  const grid = make("div", "provider-picker");
  grid.setAttribute("role", "radiogroup");
  grid.setAttribute("aria-label", "Fournisseur");

  const buttons = new Map<ApiProviderId | "custom", HTMLButtonElement>();
  const items: { id: ApiProviderId | "custom"; label: string; ready?: boolean; sub?: string }[] = [
    ...API_PROVIDERS.map(provider => ({
      id: provider.id as ApiProviderId | "custom",
      label: provider.label,
      ready: keyedProviders.has(provider.id)
    })),
    { id: "custom", label: "Autre API", sub: "Adresse perso" }
  ];

  const setSelected = (id: ApiProviderId | "custom") => {
    for (const [key, button] of buttons) button.setAttribute("aria-checked", String(key === id));
  };

  for (const item of items) {
    const btn = make("button", "provider-tile");
    btn.type = "button";
    btn.dataset.providerTile = item.id;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(item.id === initial));

    const icon = make("span", "provider-tile-icon");
    icon.append(apiProviderIcon(item.id, 16));

    const text = make("span", "provider-tile-text");
    text.append(make("span", "provider-tile-name", item.label));
    if (item.ready) text.append(make("span", "provider-tile-ready", "clé prête"));
    else if (item.sub) text.append(make("span", "provider-tile-sub", item.sub));

    btn.append(icon, text);
    btn.addEventListener("click", () => {
      setSelected(item.id);
      onSelect(item.id);
    });
    buttons.set(item.id, btn);
    grid.append(btn);
  }

  wrap.append(grid);
  return { element: wrap, setSelected };
}

/**
 * Settings section listing normalized API providers using the exact same heading, responsive
 * card grid (.engine-list), cards (.engine-item), and brand icons as the engine groups above.
 * Collapses cleanly when no provider key is set yet so the empty state stays uncluttered.
 */
export function renderProviderKeysSection(
  keyedProviders: ReadonlySet<ApiProviderId>,
  onChanged: (message: string) => Promise<void>
): HTMLElement {
  const section = make("section", "provider-keys-section");
  section.dataset.providerKeys = "true";

  const disclosure = make("details", "provider-keys-disclosure");
  if (keyedProviders.size > 0) disclosure.open = true;

  const summary = make("summary", "provider-keys-summary");
  const title = make("h4", "pane-sub engine-group-title", "Clés d’API par fournisseur");
  title.id = "engine-group-provider-keys";
  title.append(make("span", "pane-count", keyedProviders.size + " / " + API_PROVIDERS.length));
  summary.append(title);

  const list = make("ul", "engine-list provider-keys-list");
  list.setAttribute("aria-labelledby", title.id);
  list.dataset.group = "provider-keys";

  const feedback = make("p", "provider-key-feedback");
  feedback.setAttribute("role", "status");

  for (const provider of API_PROVIDERS) {
    const hasKey = keyedProviders.has(provider.id);
    const row = make("li", "engine-item provider-key-row");
    row.dataset.providerId = provider.id;

    const icon = make("span", "engine-icon");
    icon.dataset.group = "api";
    icon.append(apiProviderIcon(provider.id, 18));

    const text = make("div", "engine-text");
    const head = make("div", "engine-head");
    head.append(make("span", "engine-name", provider.label));
    const tag = make("span", "engine-tag", hasKey ? "enregistrée" : "non définie");
    tag.dataset.tone = hasKey ? "ok" : "quiet";
    head.append(tag);
    text.append(head, make("small", "engine-detail", new URL(provider.origin).host));

    const actions = make("div", "engine-actions");
    const toggle = make("button", "engine-edit", hasKey ? "Modifier" : "Définir");
    toggle.type = "button";
    actions.append(toggle);

    if (hasKey) {
      const forget = make("button", "engine-quiet engine-delete", "Oublier");
      forget.type = "button";
      forget.addEventListener("click", () => void (async () => {
        await forgetProviderKey(provider.id);
        await onChanged("Clé " + provider.label + " oubliée sur cet appareil.");
      })());
      actions.append(forget);
    }

    const editor = make("form", "provider-key-editor");
    editor.hidden = true;
    editor.noValidate = true;

    const input = make("input", "provider-key-input");
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 500;
    input.setAttribute("aria-label", "Clé d’API " + provider.label);
    input.placeholder = hasKey ? "Nouvelle clé (laissez vide pour annuler)" : provider.placeholder;

    const save = make("button", "engine-edit", "Enregistrer");
    save.type = "submit";
    const cancel = make("button", "engine-quiet", "Annuler");
    cancel.type = "button";

    const closeEditor = () => {
      editor.hidden = true;
      row.classList.remove("is-editing");
      input.value = "";
      feedback.textContent = "";
    };

    toggle.addEventListener("click", () => {
      const opening = editor.hidden;
      for (const other of list.querySelectorAll<HTMLElement>(".provider-key-editor")) other.hidden = true;
      for (const other of list.querySelectorAll<HTMLElement>(".provider-key-row")) other.classList.remove("is-editing");
      if (opening) {
        editor.hidden = false;
        row.classList.add("is-editing");
        feedback.textContent = "";
        input.focus();
      }
    });

    cancel.addEventListener("click", closeEditor);
    editor.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeEditor();
        toggle.focus();
      }
    });
    editor.addEventListener("submit", event => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) {
        feedback.textContent = "Collez d’abord une clé pour " + provider.label + ".";
        input.focus();
        return;
      }
      void (async () => {
        try {
          await setProviderKey(provider.id, value);
          await onChanged("Clé " + provider.label + " enregistrée sur cet appareil.");
        } catch (error) {
          feedback.textContent = error instanceof Error ? error.message : String(error);
        }
      })();
    });

    editor.append(input, save, cancel);
    row.append(icon, text, actions, editor);
    list.append(row);
  }

  const note = make(
    "p",
    "provider-keys-note",
    "Une clé renseignée ici est partagée par tous vos moteurs du même fournisseur, sauf si un moteur définit sa propre clé."
  );

  disclosure.append(summary, list, feedback, note);
  section.append(disclosure);
  return section;
}
