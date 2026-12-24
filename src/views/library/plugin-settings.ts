import {
  hydratePlugins,
  parsePackJson,
  parseThemeCss,
  removeImportedPlugin,
  saveImportedPack,
  saveImportedTheme,
  setPluginEnabled,
  type PluginPrefs
} from "../../data/plugins";
import type { PluginContract } from "../../plugins/contracts";
import { pluginRegistry, type RegisteredPluginInfo } from "../../plugins/registry";
import "./plugin-settings.css";

/**
 * Paramètres → Plugins: lists installed plugins (built-in or imported), lets the user toggle
 * them on/off at runtime, and imports zero-code declarative Packs (.json) and CSS Themes (.css).
 */

const CONTRACT_LABELS: Record<PluginContract, string> = {
  source: "Entrée (IN)",
  engine: "Moteur",
  output: "Sortie (OUT)",
  pack: "Pack",
  ui: "Interface"
};

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

function pluginSummary(info: RegisteredPluginInfo, prefs: PluginPrefs): string {
  if (info.description) return info.description;
  const pack = prefs.packs.find(each => each.id === info.id);
  if (pack) {
    const parts: string[] = [];
    if (pack.analystProfiles?.length) {
      const n = pack.analystProfiles.length;
      parts.push(n + (n > 1 ? " profils d’Analyste" : " profil d’Analyste"));
    }
    if (pack.folioTemplates?.length) {
      const n = pack.folioTemplates.length;
      parts.push(n + (n > 1 ? " modèles de folio" : " modèle de folio"));
    }
    return parts.join(" · ") || "Pack déclaratif sans code.";
  }
  const theme = prefs.themes.find(each => each.id === info.id);
  if (theme) return "Thème CSS déclaratif (variables et styles locaux).";
  if (info.id === "web-relay") {
    return "Relie Brinfolio à vos sessions web dans le navigateur pour envoyer des questions et vérifier les sites.";
  }
  return "Plugin enregistré via le contrat " + info.provides.map(each => CONTRACT_LABELS[each]).join(", ") + ".";
}

export async function renderPluginSettings(card: HTMLElement, changed: () => void = () => {}): Promise<void> {
  const prefs = await hydratePlugins(card.ownerDocument);
  const plugins = pluginRegistry.listAllPlugins();
  const activeCount = plugins.filter(each => each.enabled).length;

  const status = make("p", "settings-hint plugin-status");
  status.setAttribute("role", "status");

  const redraw = async (message = "") => {
    await renderPluginSettings(card, changed);
    const live = card.querySelector<HTMLElement>(".plugin-status");
    if (live) live.textContent = message;
    changed();
  };

  // Top summary + import trigger
  const bar = make("div", "plugin-bar");
  const summaryText = plugins.length
    ? plugins.length + (plugins.length > 1 ? " plugins" : " plugin") + " · " + activeCount + (activeCount > 1 ? " actifs" : " actif")
    : "Aucun plugin installé";
  const fileInput = make("input", "plugin-file-input");
  fileInput.type = "file";
  fileInput.accept = ".json,.css,application/json,text/css";
  fileInput.hidden = true;
  fileInput.setAttribute("aria-label", "Importer un Pack (.json) ou un Thème (.css)");

  const importBtn = make("button", "plugin-import-btn", "Importer un Pack ou un Thème");
  importBtn.type = "button";
  importBtn.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", () => void (async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    try {
      const content = await file.text();
      if (/\.css$/i.test(file.name)) {
        const theme = parseThemeCss(content, file.name);
        await saveImportedTheme(theme);
        await redraw("Thème « " + theme.name + " » importé et activé.");
      } else {
        const pack = parsePackJson(content, file.name);
        await saveImportedPack(pack);
        await redraw("Pack « " + pack.name + " » importé et activé.");
      }
    } catch (error) {
      status.textContent = "Import impossible : " + (error instanceof Error ? error.message : String(error));
    }
  })());

  bar.append(make("p", "plugin-count", summaryText), importBtn, fileInput);

  // Installed plugins list
  const listHeading = make("h4", "pane-sub plugin-section-title", "Plugins installés");
  const list = make("ul", "plugin-list");
  list.setAttribute("aria-label", "Plugins installés");

  if (!plugins.length) {
    const empty = make("li", "plugin-empty");
    empty.append(
      make("p", "", "Aucun plugin actif dans cette installation. Le cœur de Brinfolio fonctionne de manière autonome avec vos API et modèles locaux.")
    );
    list.append(empty);
  } else {
    for (const info of plugins) {
      const row = make("li", "plugin-item" + (info.enabled ? "" : " is-disabled"));
      row.dataset.pluginId = info.id;

      const text = make("div", "plugin-text");
      const head = make("div", "plugin-head");
      head.append(make("span", "plugin-name", info.name));
      for (const contract of info.provides) {
        const badge = make("span", "plugin-tag", CONTRACT_LABELS[contract]);
        badge.dataset.contract = contract;
        head.append(badge);
      }
      const originBadge = make("span", "plugin-tag plugin-origin", info.origin === "imported" ? "Importé" : "Local");
      head.append(originBadge);

      text.append(head, make("small", "plugin-detail", pluginSummary(info, prefs)));

      const actions = make("div", "plugin-actions");
      const toggleLabel = make("label", "plugin-toggle");
      const checkbox = make("input");
      checkbox.type = "checkbox";
      checkbox.checked = info.enabled;
      checkbox.setAttribute("aria-label", (info.enabled ? "Désactiver " : "Activer ") + info.name);
      checkbox.addEventListener("change", () => void (async () => {
        const next = checkbox.checked;
        await setPluginEnabled(info.id, next);
        await redraw("« " + info.name + " » " + (next ? "activé." : "désactivé."));
      })());
      toggleLabel.append(checkbox, make("span", "", info.enabled ? "Actif" : "Désactivé"));
      actions.append(toggleLabel);

      if (info.origin === "imported") {
        const del = make("button", "plugin-delete", "Supprimer");
        del.type = "button";
        del.addEventListener("click", () => void (async () => {
          if (!confirm("Supprimer « " + info.name + " » ?")) return;
          await removeImportedPlugin(info.id);
          await redraw("« " + info.name + " » supprimé.");
        })());
        actions.append(del);
      }

      row.append(text, actions);
      list.append(row);
    }
  }

  // Declarative import info + security guarantee
  const catalogHeading = make("h4", "pane-sub plugin-section-title", "Packs, thèmes et catalogue");
  const note = make("div", "plugin-note");
  note.append(
    make(
      "p",
      "",
      "Les Packs déclaratifs (.json : profils d’Analyste, modèles de folios) et Thèmes (.css) s’importent sans aucun code exécutable et sans accès à vos clés d’API."
    ),
    make(
      "p",
      "plugin-note-sub",
      "Les connecteurs externes (Entrées IN, Sorties OUT, Moteurs) s’isolent par protocole (MCP / serveur local) ou via le dossier plugins/ au build (BRINFOLIO_PLUGIN_DIRS)."
    )
  );

  card.replaceChildren(bar, status, listHeading, list, catalogHeading, note);
}
