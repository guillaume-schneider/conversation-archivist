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
import { settingSwitch } from "./settings-rows";
import { showToast } from "./toast";
import "./plugin-settings.css";

/**
 * Paramètres → Plugins: manages installed plugins (built-in or imported), lets the user filter
 * and toggle them at runtime with native switches, and import zero-code declarative Packs (.json)
 * and CSS Themes (.css) by click or drag-and-drop.
 */

const CONTRACT_LABELS: Record<PluginContract, string> = {
  source: "Entrée (IN)",
  engine: "Moteur",
  output: "Sortie (OUT)",
  pack: "Pack",
  ui: "Interface"
};

const CONTRACT_TONES: Record<PluginContract, string> = {
  engine: "ok",
  source: "info",
  output: "info",
  pack: "warn",
  ui: "ok"
};

type FilterKey = "all" | "active" | "engine" | "pack" | "ui";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "Tous" },
  { key: "active", label: "Actifs" },
  { key: "engine", label: "Moteurs & Sources" },
  { key: "pack", label: "Packs" },
  { key: "ui", label: "Thèmes" }
];

const SAMPLE_PACK = JSON.stringify(
  {
    name: "Revue d’architecture",
    description: "Grille d’analyse pour examiner les choix techniques et les compromis.",
    analystProfiles: [
      {
        id: "arch-review",
        name: "Revue d’architecture",
        prompt: "Identifie les décisions d’architecture, les compromis retenus, les risques et les questions ouvertes."
      }
    ],
    folioTemplates: [
      {
        id: "adr",
        name: "Fiche de décision (ADR)",
        sections: ["Contexte", "Décision retenue", "Alternatives écartées", "Conséquences"]
      }
    ]
  },
  null,
  2
);

const SAMPLE_THEME = [
  "/* @name Papier chaud */",
  "/* @description Teintes papier crème et encre douce pour la lecture longue. */",
  ":root {",
  "  --bg: oklch(0.975 0.014 90);",
  "  --surface: oklch(0.992 0.008 90);",
  "  --sunken: oklch(0.952 0.016 90);",
  "  --accent: oklch(0.42 0.09 155);",
  "  --accent-solid: oklch(0.42 0.09 155);",
  "}",
  ""
].join("\n");

const SVG_NS = "http://www.w3.org/2000/svg";

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

function iconSvg(kind: "relay" | "pack" | "theme" | "plugin" | "upload" | "shield" | "download", size = 18): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths: Record<typeof kind, string[]> = {
    relay: [
      "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z",
      "M2 12h20",
      "M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"
    ],
    pack: [
      "M12 3l8 4.5-8 4.5-8-4.5L12 3z",
      "M4 12l8 4.5 8-4.5",
      "M4 16.5l8 4.5 8-4.5"
    ],
    theme: [
      "M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4a5 5 0 0 0 5-5 9 9 0 0 0-9-4z",
      "M7.5 10.5h.01",
      "M10.5 7.5h.01",
      "M14.5 7.5h.01"
    ],
    plugin: [
      "M12 3a2.5 2.5 0 0 1 2.5 2.5V7H18a2 2 0 0 1 2 2v3.5h-1.5a2.5 2.5 0 0 0 0 5H20V20a1 1 0 0 1-1 1h-3.5v-1.5a2.5 2.5 0 0 0-5 0V21H5a1 1 0 0 1-1-1v-3.5h1.5a2.5 2.5 0 0 0 0-5H4V9a2 2 0 0 1 2-2h3.5V5.5A2.5 2.5 0 0 1 12 3z"
    ],
    upload: [
      "M12 16V4",
      "m7 9 5-5 5 5",
      "M4 20h16"
    ],
    shield: [
      "M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z",
      "m9.5 12 1.8 1.8 3.7-3.8"
    ],
    download: [
      "M12 4v11",
      "m7 11 5 5 5-5",
      "M5 19h14"
    ]
  };
  for (const d of paths[kind]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function pluginIconKind(info: RegisteredPluginInfo): "relay" | "pack" | "theme" | "plugin" {
  if (info.id === "web-relay" || info.provides.includes("engine")) return "relay";
  if (info.provides.includes("pack")) return "pack";
  if (info.provides.includes("ui")) return "theme";
  return "plugin";
}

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
  if (theme) return "Thème CSS déclaratif appliqué en direct (variables et styles locaux).";
  if (info.id === "web-relay") {
    return "Ajoute vos 6 sites IA dans Moteurs et active la mise à jour, la vérification et le relais depuis le navigateur.";
  }
  return "Plugin enregistré via le contrat " + info.provides.map(each => CONTRACT_LABELS[each]).join(", ") + ".";
}

function pluginDetails(info: RegisteredPluginInfo, prefs: PluginPrefs): string[] {
  if (info.id === "web-relay") {
    return [
      "Sites pris en charge : ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Mistral.",
      "Désactivable à tout moment : l’Analyste, Ollama et vos clés d’API continuent de fonctionner de façon autonome."
    ];
  }
  const pack = prefs.packs.find(each => each.id === info.id);
  if (pack) {
    const lines: string[] = [];
    if (pack.analystProfiles?.length) {
      lines.push("Profils d’Analyste : " + pack.analystProfiles.map(p => p.name).join(", "));
    }
    if (pack.folioTemplates?.length) {
      lines.push("Modèles de folio : " + pack.folioTemplates.map(t => t.name).join(", "));
    }
    return lines;
  }
  const theme = prefs.themes.find(each => each.id === info.id);
  if (theme) {
    const vars = theme.css.match(/--[a-z0-9-]+/gi) ?? [];
    const unique = [...new Set(vars)];
    return [unique.length ? "Variables CSS surchargées : " + unique.slice(0, 8).join(", ") + (unique.length > 8 ? "…" : "") : "Feuille de style locale active."];
  }
  return [];
}

function matchesFilter(info: RegisteredPluginInfo, filter: FilterKey): boolean {
  if (filter === "all") return true;
  if (filter === "active") return info.enabled;
  if (filter === "engine") return info.provides.includes("engine") || info.provides.includes("source");
  if (filter === "pack") return info.provides.includes("pack");
  if (filter === "ui") return info.provides.includes("ui");
  return true;
}

function downloadText(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let currentFilter: FilterKey = "all";

export async function renderPluginSettings(card: HTMLElement, changed: () => void = () => {}): Promise<void> {
  const prefs = await hydratePlugins(card.ownerDocument);
  const plugins = pluginRegistry.listAllPlugins();
  const activeCount = plugins.filter(each => each.enabled).length;

  const status = make("p", "plugin-status");
  status.setAttribute("role", "status");

  const setStatus = (message: string, isError = false) => {
    status.textContent = message;
    if (message) showToast(message, { tone: isError ? "error" : "ok", doc: card.ownerDocument });
  };

  const redraw = async (message = "", isError = false) => {
    await renderPluginSettings(card, changed);
    const live = card.querySelector<HTMLElement>(".plugin-status");
    if (live) live.textContent = message;
    if (message) showToast(message, { tone: isError ? "error" : "ok", doc: card.ownerDocument });
    changed();
  };

  const importFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    const importedNames: string[] = [];
    try {
      for (const file of list) {
        const content = await file.text();
        if (/\.css$/i.test(file.name)) {
          const theme = parseThemeCss(content, file.name);
          await saveImportedTheme(theme);
          importedNames.push("Thème « " + theme.name + " »");
        } else {
          const pack = parsePackJson(content, file.name);
          await saveImportedPack(pack);
          importedNames.push("Pack « " + pack.name + " »");
        }
      }
      await redraw(importedNames.join(", ") + (importedNames.length > 1 ? " importés et activés." : " importé et activé."));
    } catch (error) {
      setStatus("Import impossible : " + (error instanceof Error ? error.message : String(error)), true);
    }
  };

  // Top bar: summary + primary CTA
  const bar = make("div", "plugin-bar");
  const summaryText = plugins.length
    ? plugins.length + (plugins.length > 1 ? " plugins" : " plugin") + " · " + activeCount + (activeCount > 1 ? " actifs" : " actif")
    : "Aucun plugin installé";

  const fileInput = make("input", "plugin-file-input");
  fileInput.type = "file";
  fileInput.accept = ".json,.css,application/json,text/css";
  fileInput.multiple = true;
  fileInput.hidden = true;
  fileInput.setAttribute("aria-label", "Importer un Pack (.json) ou un Thème (.css)");
  fileInput.addEventListener("change", () => {
    const files = fileInput.files ? Array.from(fileInput.files) : [];
    fileInput.value = "";
    void importFiles(files);
  });

  const importBtn = make("button", "plugin-import-btn");
  importBtn.type = "button";
  importBtn.append(iconSvg("upload", 15), make("span", "", "Importer un Pack ou un Thème"));
  importBtn.addEventListener("click", () => fileInput.click());

  bar.append(make("p", "plugin-count", summaryText), importBtn, fileInput);

  // Filter chips (shown when there are multiple plugins)
  const filtersBar = make("div", "plugin-filters");
  filtersBar.setAttribute("role", "tablist");
  filtersBar.setAttribute("aria-label", "Filtrer les plugins");
  if (plugins.length <= 1) {
    currentFilter = "all";
    filtersBar.hidden = true;
  } else {
    for (const { key, label } of FILTERS) {
      const count = plugins.filter(info => matchesFilter(info, key)).length;
      if (key !== "all" && key !== "active" && count === 0) continue;
      const chip = make("button", "plugin-filter");
      chip.type = "button";
      chip.setAttribute("role", "tab");
      chip.setAttribute("aria-selected", String(currentFilter === key));
      chip.classList.toggle("is-selected", currentFilter === key);
      chip.append(make("span", "", label), make("span", "plugin-filter-count", String(count)));
      chip.addEventListener("click", () => {
        currentFilter = key;
        void renderPluginSettings(card, changed);
      });
      filtersBar.append(chip);
    }
  }

  // Installed plugins list
  const visiblePlugins = plugins.filter(info => matchesFilter(info, currentFilter));
  const listHeading = make("h4", "pane-sub plugin-section-title", "Plugins installés");
  if (plugins.length) listHeading.append(make("span", "pane-count", String(visiblePlugins.length)));

  const list = make("ul", "plugin-list");
  list.setAttribute("aria-label", "Plugins installés");

  if (!visiblePlugins.length) {
    const empty = make("li", "plugin-empty");
    empty.append(
      make(
        "p",
        "",
        plugins.length
          ? "Aucun plugin ne correspond à ce filtre."
          : "Aucun plugin installé. Le cœur de Brinfolio fonctionne de manière autonome avec vos modèles locaux et vos clés d’API."
      )
    );
    list.append(empty);
  } else {
    for (const info of visiblePlugins) {
      const row = make("li", "plugin-item" + (info.enabled ? "" : " is-disabled"));
      row.dataset.pluginId = info.id;

      const iconWrap = make("span", "plugin-icon" + (info.enabled ? " is-active" : ""));
      iconWrap.append(iconSvg(pluginIconKind(info), 18));

      const text = make("div", "plugin-text");
      const head = make("div", "plugin-head");
      head.append(make("span", "plugin-name", info.name));

      const stateDot = make("span", "plugin-state" + (info.enabled ? " is-on" : ""), info.enabled ? "Actif" : "Désactivé");
      head.append(stateDot);

      for (const contract of info.provides) {
        const badge = make("span", "plugin-tag", CONTRACT_LABELS[contract]);
        badge.dataset.contract = contract;
        badge.dataset.tone = CONTRACT_TONES[contract];
        head.append(badge);
      }
      head.append(make("span", "plugin-tag plugin-origin", info.origin === "imported" ? "Importé" : "Local"));

      text.append(head, make("p", "plugin-detail", pluginSummary(info, prefs)));

      const extraLines = pluginDetails(info, prefs);
      if (extraLines.length) {
        const meta = make("div", "plugin-meta");
        for (const line of extraLines) meta.append(make("span", "plugin-meta-line", line));
        text.append(meta);
      }

      const actions = make("div", "plugin-actions");
      const checkbox = document.createElement("input");
      checkbox.checked = info.enabled;
      checkbox.setAttribute("aria-label", (info.enabled ? "Désactiver " : "Activer ") + info.name);
      checkbox.addEventListener("change", () => void (async () => {
        const next = checkbox.checked;
        await setPluginEnabled(info.id, next);
        await redraw("« " + info.name + " » " + (next ? "activé." : "désactivé."));
      })());
      const sw = settingSwitch(checkbox);
      sw.classList.add("plugin-switch");
      actions.append(sw);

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

      row.append(iconWrap, text, actions);
      list.append(row);
    }
  }

  // Drag-and-drop import zone + starter templates
  const importHeading = make("h4", "pane-sub plugin-section-title", "Packs déclaratifs et thèmes CSS");
  const dropzone = make("div", "plugin-dropzone");
  dropzone.setAttribute("role", "region");
  dropzone.setAttribute("aria-label", "Importer un Pack ou un Thème par glisser-déposer");

  const dropMain = make("div", "plugin-drop-main");
  dropMain.append(
    iconSvg("upload", 20),
    make("div", "plugin-drop-text")
  );
  dropMain.querySelector(".plugin-drop-text")!.append(
    make("strong", "", "Glissez un fichier .json (Pack) ou .css (Thème) ici"),
    make("span", "", "Ou cliquez sur « Importer un Pack ou un Thème » pour parcourir vos fichiers.")
  );

  dropzone.addEventListener("dragover", event => {
    event.preventDefault();
    dropzone.classList.add("is-dragover");
  });
  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("is-dragover");
  });
  dropzone.addEventListener("drop", event => {
    event.preventDefault();
    dropzone.classList.remove("is-dragover");
    const files = event.dataTransfer?.files;
    if (files?.length) void importFiles(files);
  });

  const templates = make("div", "plugin-templates");
  templates.append(make("span", "plugin-templates-label", "Modèles prêts à adapter :"));

  const samplePackBtn = make("button", "plugin-template-btn");
  samplePackBtn.type = "button";
  samplePackBtn.append(iconSvg("download", 13), make("span", "", "Pack exemple (.json)"));
  samplePackBtn.addEventListener("click", () => downloadText("pack-architecture.json", SAMPLE_PACK, "application/json"));

  const sampleThemeBtn = make("button", "plugin-template-btn");
  sampleThemeBtn.type = "button";
  sampleThemeBtn.append(iconSvg("download", 13), make("span", "", "Thème exemple (.css)"));
  sampleThemeBtn.addEventListener("click", () => downloadText("theme-papier-chaud.css", SAMPLE_THEME, "text/css"));

  templates.append(samplePackBtn, sampleThemeBtn);
  dropzone.append(dropMain, templates);

  // Security & isolation footer (matches engine-keynote style)
  const keynote = make("p", "plugin-keynote");
  keynote.append(
    iconSvg("shield", 15),
    make(
      "span",
      "",
      "Les Packs et Thèmes importés n’exécutent aucun script et n’accèdent jamais à vos clés d’API. Les connecteurs externes (Entrées IN, Sorties OUT, Moteurs) restent isolés par protocole ou au build."
    )
  );

  card.replaceChildren(bar, status, filtersBar, listHeading, list, importHeading, dropzone, keynote);
}
