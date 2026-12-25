import { apiProviderForUrl, type ApiProviderId } from "./api-providers";
import type { Engine } from "./engine";

/**
 * The API keys of the moteurs (docs/moteurs.md, step 5): on this device only. Kept in
 * chrome.storage.local, which no backup, sync, export or central base reads: the engines'
 * fiches travel, their keys never. Known providers have a shared slot (`providerKeys`) so one
 * key can serve all engines on that service; an engine may still store its own override
 * (`engineKeys`), which takes precedence. An engine that came from another browser says its key
 * is to be typed here.
 */

const KEYS = "engineKeys";
const PROVIDER_KEYS = "providerKeys";

type Keys = Record<string, string>;

const LOCAL_PREFIX = "brinfolio.device.";

interface KeyStore {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

function area(): KeyStore {
  const local = globalThis.chrome?.storage?.local;
  if (local) return local;
  if (typeof localStorage !== "undefined") {
    return {
      async get(key: string) {
        try {
          const raw = localStorage.getItem(LOCAL_PREFIX + key);
          return raw ? { [key]: JSON.parse(raw) } : {};
        } catch {
          return {};
        }
      },
      async set(items: Record<string, unknown>) {
        for (const [key, value] of Object.entries(items)) {
          localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(value));
        }
      }
    };
  }
  throw new Error("Le rangement des clés n’est pas disponible ici.");
}

async function readMap(storageKey: string): Promise<Keys> {
  const stored = (await area().get(storageKey))[storageKey];
  return stored && typeof stored === "object" ? stored as Keys : {};
}

function cleanKey(key: string): string {
  const clean = key.trim();
  if (!clean) return "";
  if (clean.length > 500 || /\s/.test(clean)) throw new Error("Cette clé d’API n’a pas la forme attendue (un seul mot, sans espace).");
  return clean;
}

/** The key stored specifically for an engine on this device, if it was typed here. */
export async function engineKey(id: string): Promise<string | undefined> {
  return (await readMap(KEYS))[id] || undefined;
}

/** The engines that have their own key on this device. */
export async function keyedEngines(): Promise<Set<string>> {
  try {
    return new Set(Object.keys(await readMap(KEYS)));
  } catch {
    return new Set();
  }
}

export async function setEngineKey(id: string, key: string): Promise<void> {
  const clean = cleanKey(key);
  if (!clean) return;
  await area().set({ [KEYS]: { ...await readMap(KEYS), [id]: clean } });
}

export async function forgetEngineKey(id: string): Promise<void> {
  const { [id]: _, ...rest } = await readMap(KEYS).catch(() => ({} as Keys));
  await area().set({ [KEYS]: rest }).catch(() => {});
}

/** The shared key stored for a normalized provider on this device. */
export async function providerKey(id: ApiProviderId): Promise<string | undefined> {
  return (await readMap(PROVIDER_KEYS))[id] || undefined;
}

/** The shared key matching a service URL, if that URL belongs to a known provider. */
export async function providerKeyForUrl(url: string | undefined): Promise<string | undefined> {
  const provider = apiProviderForUrl(url);
  return provider ? providerKey(provider.id) : undefined;
}

/** The normalized providers that have a shared key on this device. */
export async function keyedProviders(): Promise<Set<ApiProviderId>> {
  try {
    return new Set(Object.keys(await readMap(PROVIDER_KEYS)) as ApiProviderId[]);
  } catch {
    return new Set();
  }
}

export async function setProviderKey(id: ApiProviderId, key: string): Promise<void> {
  const clean = cleanKey(key);
  if (!clean) return;
  await area().set({ [PROVIDER_KEYS]: { ...await readMap(PROVIDER_KEYS), [id]: clean } });
}

export async function forgetProviderKey(id: ApiProviderId): Promise<void> {
  const { [id]: _, ...rest } = await readMap(PROVIDER_KEYS).catch(() => ({} as Keys));
  await area().set({ [PROVIDER_KEYS]: rest }).catch(() => {});
}

/**
 * Resolves the API key to use for an engine: its own override first, then the shared key for
 * its normalized provider (when its URL matches a known provider).
 */
export async function resolveEngineKey(engine: Pick<Engine, "id" | "url">): Promise<string | undefined> {
  const own = await engineKey(engine.id);
  if (own) return own;
  return providerKeyForUrl(engine.url);
}

/** Pure helper describing where an engine's key comes from on this device. */
export function engineKeySource(
  engine: Pick<Engine, "id" | "url">,
  engineIds: ReadonlySet<string>,
  providerIds: ReadonlySet<ApiProviderId>
): "engine" | "provider" | undefined {
  if (engineIds.has(engine.id)) return "engine";
  const provider = apiProviderForUrl(engine.url);
  if (provider && providerIds.has(provider.id)) return "provider";
  return undefined;
}

/** Said when an engine that needs its key has none here. */
export function missingKey(name: string, providerLabel?: string): string {
  if (providerLabel) {
    return "La clé d’API de « " + name + " » est à saisir sur cet appareil : Paramètres → Moteurs → Clés d’API par fournisseur (" + providerLabel + ") ou Modifier.";
  }
  return "La clé d’API de « " + name + " » est à saisir sur cet appareil : Paramètres → Moteurs → Modifier";
}
