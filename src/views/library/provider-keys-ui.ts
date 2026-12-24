import "./provider-keys-ui.css";
import { API_PROVIDERS, type ApiProviderId } from "../../engines/api-providers";
import { forgetProviderKey, setProviderKey } from "../../engines/keys";

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Compact settings section listing normalized API providers with their dedicated on-device key
 * slots (`providerKeys` in chrome.storage.local). Keys entered here serve every engine targeting
 * the same origin unless that engine defines its own override.
 */
export function renderProviderKeysSection(
  keyedProviders: ReadonlySet<ApiProviderId>,
  onChanged: (message: string) => Promise<void>
): HTMLDetailsElement {
  const section = make("details", "provider-keys");
  section.dataset.providerKeys = "true";
  if (keyedProviders.size > 0) section.open = true;

  const summary = make("summary", "provider-keys-summary");
  summary.append(
    make("span", "", "Clés d’API par fournisseur"),
    make("span", "pane-count", keyedProviders.size + " / " + API_PROVIDERS.length)
  );

  const note = make(
    "p",
    "provider-keys-note",
    "Renseignez une clé une seule fois par fournisseur : elle sera partagée par tous vos moteurs sur ce service, sauf si un moteur définit sa propre clé."
  );

  const list = make("ul", "provider-keys-list");
  const feedback = make("p", "provider-key-feedback");
  feedback.setAttribute("role", "status");

  for (const provider of API_PROVIDERS) {
    const hasKey = keyedProviders.has(provider.id);
    const row = make("li", "provider-key-row");
    row.dataset.providerId = provider.id;

    const meta = make("div", "provider-key-meta");
    const head = make("div", "provider-key-head");
    head.append(make("span", "provider-key-label", provider.label));
    const tag = make("span", "engine-tag", hasKey ? "enregistrée" : "non définie");
    tag.dataset.tone = hasKey ? "ok" : "quiet";
    head.append(tag);
    meta.append(head, make("small", "provider-key-origin", new URL(provider.origin).host));

    const input = make("input", "provider-key-input");
    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 500;
    input.setAttribute("aria-label", "Clé d’API " + provider.label);
    input.placeholder = hasKey ? "Enregistrée : laissez vide ou remplacez" : provider.placeholder;

    const actions = make("div", "provider-key-actions");
    const save = make("button", "engine-edit", "Enregistrer");
    save.type = "button";
    save.addEventListener("click", () => void (async () => {
      const value = input.value.trim();
      if (!value) {
        feedback.textContent = "Collez d’abord une clé pour " + provider.label + ".";
        input.focus();
        return;
      }
      try {
        await setProviderKey(provider.id, value);
        input.value = "";
        await onChanged("Clé " + provider.label + " enregistrée sur cet appareil.");
      } catch (error) {
        feedback.textContent = error instanceof Error ? error.message : String(error);
      }
    })());
    actions.append(save);

    if (hasKey) {
      const forget = make("button", "engine-quiet engine-delete", "Oublier");
      forget.type = "button";
      forget.addEventListener("click", () => void (async () => {
        await forgetProviderKey(provider.id);
        await onChanged("Clé " + provider.label + " oubliée sur cet appareil.");
      })());
      actions.append(forget);
    }

    row.append(meta, input, actions);
    list.append(row);
  }

  section.append(summary, note, list, feedback);
  return section;
}
