import { getSetting, updateSetting } from "./store";
import { pluginRegistry } from "../plugins/registry";

/**
 * Local persistence for plugin activation states and user-imported declarative plugins
 * (zero-code Packs and CSS Themes).
 */

export interface StoredPack {
  id: string;
  name: string;
  description?: string;
  analystProfiles?: { id: string; name: string; prompt: string }[];
  folioTemplates?: { id: string; name: string; sections: string[] }[];
  importedAt: string;
}

export interface StoredTheme {
  id: string;
  name: string;
  description?: string;
  css: string;
  importedAt: string;
}

export interface PluginPrefs {
  disabled: string[];
  packs: StoredPack[];
  themes: StoredTheme[];
}

const KEY = "plugins";
const THEME_STYLE_ID = "brinfolio-plugin-themes";
const ID_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
const MAX_CSS_BYTES = 128 * 1024;
const UNSAFE_CSS = /@import\b|expression\s*\(|javascript:|<\/style|url\s*\(\s*["']?\s*(?:https?:|\/\/)/i;

const emptyPrefs = (): PluginPrefs => ({ disabled: [], packs: [], themes: [] });

function slugify(input: string, prefix: string): string {
  const cleaned = input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const candidate = prefix + "-" + (cleaned || "custom");
  return ID_PATTERN.test(candidate) ? candidate : prefix + "-" + crypto.randomUUID().slice(0, 8);
}

function cleanText(value: unknown, max = 120): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** Validates and normalises a declarative Pack JSON file. */
export function parsePackJson(raw: string, fallbackName = "Pack importé"): StoredPack {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Fichier JSON invalide.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Un pack déclaratif doit être un objet JSON.");
  }
  const obj = data as Record<string, unknown>;
  const name = cleanText(obj.name, 80) ?? cleanText(fallbackName.replace(/\.json$/i, ""), 80) ?? "Pack importé";
  const rawId = typeof obj.id === "string" && ID_PATTERN.test(obj.id.trim()) ? obj.id.trim() : slugify(name, "pack");
  const description = cleanText(obj.description, 240);

  const analystProfiles: NonNullable<StoredPack["analystProfiles"]> = [];
  if (Array.isArray(obj.analystProfiles)) {
    for (const item of obj.analystProfiles) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const profileName = cleanText(entry.name, 80);
      const prompt = cleanText(entry.prompt, 4000);
      if (!profileName || !prompt) continue;
      const profileId = cleanText(entry.id, 40) ?? slugify(profileName, "profile");
      analystProfiles.push({ id: profileId, name: profileName, prompt });
    }
  }

  const folioTemplates: NonNullable<StoredPack["folioTemplates"]> = [];
  if (Array.isArray(obj.folioTemplates)) {
    for (const item of obj.folioTemplates) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const tplName = cleanText(entry.name, 80);
      const sections = Array.isArray(entry.sections)
        ? entry.sections.map(each => cleanText(each, 120)).filter((each): each is string => Boolean(each))
        : [];
      if (!tplName || !sections.length) continue;
      const tplId = cleanText(entry.id, 40) ?? slugify(tplName, "folio");
      folioTemplates.push({ id: tplId, name: tplName, sections });
    }
  }

  if (!analystProfiles.length && !folioTemplates.length) {
    throw new Error("Ce pack ne contient ni profil d’Analyste (analystProfiles) ni modèle de folio (folioTemplates).");
  }

  return {
    id: rawId,
    name,
    ...(description ? { description } : {}),
    ...(analystProfiles.length ? { analystProfiles } : {}),
    ...(folioTemplates.length ? { folioTemplates } : {}),
    importedAt: new Date().toISOString()
  };
}

/** Validates a declarative CSS theme (local rules and variables only, no remote imports or scripts). */
export function parseThemeCss(raw: string, filename = "theme.css"): StoredTheme {
  const css = raw.trim();
  if (!css) throw new Error("Le fichier CSS est vide.");
  if (css.length > MAX_CSS_BYTES) throw new Error("Le thème CSS dépasse la taille maximale autorisée (128 Ko).");
  if (UNSAFE_CSS.test(css)) {
    throw new Error("Ce thème CSS contient une règle refusée (@import, url distante ou balise de fermeture).");
  }
  const baseName = cleanText(filename.replace(/\.css$/i, ""), 80) ?? "Thème personnalisé";
  const headerName = css.match(/\/\*\s*@name\s+([^\n*]{1,80})/i)?.[1]?.trim();
  const headerDesc = css.match(/\/\*\s*@description\s+([^\n*]{1,240})/i)?.[1]?.trim();
  const name = cleanText(headerName, 80) ?? baseName;
  const description = cleanText(headerDesc, 240);
  return {
    id: slugify(name, "theme"),
    name,
    ...(description ? { description } : {}),
    css,
    importedAt: new Date().toISOString()
  };
}

export async function readPluginPrefs(): Promise<PluginPrefs> {
  const saved = await getSetting<Partial<PluginPrefs>>(KEY);
  return {
    disabled: Array.isArray(saved?.disabled) ? saved.disabled.filter((each): each is string => typeof each === "string") : [],
    packs: Array.isArray(saved?.packs) ? saved.packs : [],
    themes: Array.isArray(saved?.themes) ? saved.themes : []
  };
}

export async function setPluginEnabled(id: string, enabled: boolean): Promise<PluginPrefs> {
  let updated = emptyPrefs();
  await updateSetting<PluginPrefs>(KEY, current => {
    const base: PluginPrefs = {
      disabled: Array.isArray(current?.disabled) ? current.disabled : [],
      packs: Array.isArray(current?.packs) ? current.packs : [],
      themes: Array.isArray(current?.themes) ? current.themes : []
    };
    const nextDisabled = new Set(base.disabled);
    if (enabled) nextDisabled.delete(id);
    else nextDisabled.add(id);
    updated = { ...base, disabled: [...nextDisabled] };
    return updated;
  });
  syncPluginsToRegistry(updated);
  return updated;
}

export async function saveImportedPack(pack: StoredPack): Promise<PluginPrefs> {
  let updated = emptyPrefs();
  await updateSetting<PluginPrefs>(KEY, current => {
    const base: PluginPrefs = {
      disabled: Array.isArray(current?.disabled) ? current.disabled : [],
      packs: Array.isArray(current?.packs) ? current.packs : [],
      themes: Array.isArray(current?.themes) ? current.themes : []
    };
    const packs = [...base.packs.filter(each => each.id !== pack.id), pack];
    const disabled = base.disabled.filter(each => each !== pack.id);
    updated = { ...base, packs, disabled };
    return updated;
  });
  syncPluginsToRegistry(updated);
  return updated;
}

export async function saveImportedTheme(theme: StoredTheme): Promise<PluginPrefs> {
  let updated = emptyPrefs();
  await updateSetting<PluginPrefs>(KEY, current => {
    const base: PluginPrefs = {
      disabled: Array.isArray(current?.disabled) ? current.disabled : [],
      packs: Array.isArray(current?.packs) ? current.packs : [],
      themes: Array.isArray(current?.themes) ? current.themes : []
    };
    const themes = [...base.themes.filter(each => each.id !== theme.id), theme];
    const disabled = base.disabled.filter(each => each !== theme.id);
    updated = { ...base, themes, disabled };
    return updated;
  });
  syncPluginsToRegistry(updated);
  return updated;
}

export async function removeImportedPlugin(id: string): Promise<PluginPrefs> {
  let updated = emptyPrefs();
  await updateSetting<PluginPrefs>(KEY, current => {
    const base: PluginPrefs = {
      disabled: Array.isArray(current?.disabled) ? current.disabled : [],
      packs: Array.isArray(current?.packs) ? current.packs : [],
      themes: Array.isArray(current?.themes) ? current.themes : []
    };
    updated = {
      disabled: base.disabled.filter(each => each !== id),
      packs: base.packs.filter(each => each.id !== id),
      themes: base.themes.filter(each => each.id !== id)
    };
    return updated;
  });
  syncPluginsToRegistry(updated);
  return updated;
}

/** Applies active UIPlugin CSS themes into a dedicated style element in document.head. */
export function applyPluginThemes(doc: Document | undefined = globalThis.document): void {
  if (!doc?.head) return;
  const css = pluginRegistry
    .uiPlugins()
    .map(plugin => plugin.themeCss?.trim())
    .filter((each): each is string => Boolean(each))
    .join("\n\n");
  let style = doc.getElementById(THEME_STYLE_ID) as HTMLStyleElement | null;
  if (!css) {
    style?.remove();
    return;
  }
  if (!style) {
    style = doc.createElement("style");
    style.id = THEME_STYLE_ID;
    doc.head.append(style);
  }
  style.textContent = css;
}

/** Synchronises persisted plugin preferences, imported packs and themes into pluginRegistry. */
export function syncPluginsToRegistry(prefs: PluginPrefs, doc: Document | undefined = globalThis.document): void {
  const desiredImported = new Set([...prefs.packs.map(p => p.id), ...prefs.themes.map(t => t.id)]);
  for (const existing of pluginRegistry.listAllPlugins()) {
    if (existing.origin === "imported" && !desiredImported.has(existing.id)) {
      pluginRegistry.unregisterPlugin(existing.id);
    }
  }
  for (const pack of prefs.packs) {
    pluginRegistry.unregisterPlugin(pack.id);
    pluginRegistry.registerLibraryPlugin(
      {
        id: pack.id,
        name: pack.name,
        provides: ["pack"],
        setup(registry) {
          registry.registerPackPlugin({
            id: pack.id,
            name: pack.name,
            ...(pack.analystProfiles ? { analystProfiles: pack.analystProfiles } : {}),
            ...(pack.folioTemplates ? { folioTemplates: pack.folioTemplates } : {})
          });
        }
      },
      "imported",
      pack.description
    );
  }
  for (const theme of prefs.themes) {
    pluginRegistry.unregisterPlugin(theme.id);
    pluginRegistry.registerLibraryPlugin(
      {
        id: theme.id,
        name: theme.name,
        provides: ["ui"],
        setup(registry) {
          registry.registerUIPlugin({
            id: theme.id,
            name: theme.name,
            themeCss: theme.css
          });
        }
      },
      "imported",
      theme.description
    );
  }
  pluginRegistry.applyDisabled(prefs.disabled);
  applyPluginThemes(doc);
}

/** Loads persisted plugin state at startup and applies it to pluginRegistry + document themes. */
export async function hydratePlugins(doc: Document | undefined = globalThis.document): Promise<PluginPrefs> {
  const prefs = await readPluginPrefs();
  syncPluginsToRegistry(prefs, doc);
  return prefs;
}
