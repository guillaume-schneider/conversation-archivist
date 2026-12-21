/**
 * The API keys of the moteurs (docs/moteurs.md, step 5): on this device only. Kept in
 * chrome.storage.local, which no backup, sync, export or central base reads: the engines'
 * fiches travel, their keys never. An engine that came from another browser says its key is
 * to be typed here.
 */

const KEYS = "engineKeys";

type Keys = Record<string, string>;

function area(): chrome.storage.StorageArea {
  const local = globalThis.chrome?.storage?.local;
  if (!local) throw new Error("Le rangement des clés n’est pas disponible ici.");
  return local;
}

async function keys(): Promise<Keys> {
  const stored = (await area().get(KEYS))[KEYS];
  return stored && typeof stored === "object" ? stored as Keys : {};
}

/** The key of an engine on this device, if it was typed here. */
export async function engineKey(id: string): Promise<string | undefined> {
  return (await keys())[id] || undefined;
}

/** The engines that have their key on this device. */
export async function keyedEngines(): Promise<Set<string>> {
  try {
    return new Set(Object.keys(await keys()));
  } catch {
    return new Set();
  }
}

export async function setEngineKey(id: string, key: string): Promise<void> {
  const clean = key.trim();
  if (!clean) return;
  if (clean.length > 500 || /\s/.test(clean)) throw new Error("Cette clé d’API n’a pas la forme attendue (un seul mot, sans espace).");
  await area().set({ [KEYS]: { ...await keys(), [id]: clean } });
}

export async function forgetEngineKey(id: string): Promise<void> {
  const { [id]: _, ...rest } = await keys().catch(() => ({} as Keys));
  await area().set({ [KEYS]: rest }).catch(() => {});
}

/** Said when an engine that needs its key has none here. */
export function missingKey(name: string): string {
  return "La clé d’API de « " + name + " » est à saisir sur cet appareil : Paramètres → Moteurs → Modifier";
}
