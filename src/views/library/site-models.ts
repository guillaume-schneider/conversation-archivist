import type { RelayChoices } from "../../plugins/contracts";

/**
 * The models and power levels each site offered the last time its menu was read, wherever it was
 * read (« Répondre », a moteur's menu, a consultation): the menu of a conversation held here shows
 * them at once, without opening the site's window just to look. Names only, nothing of a
 * conversation; on this device.
 */
const KEY = "archivist.siteModels.";

export function rememberChoices(site: string, choices: RelayChoices): void {
  if (!choices.models.length && !choices.power && !choices.defaultOnly) return;
  const kept: RelayChoices = {
    ...(choices.current ? { current: choices.current } : {}),
    models: choices.models.map(({ label, detail }) => ({ label, ...(detail ? { detail } : {}), selected: false })),
    ...(choices.power ? { power: { ...(choices.power.current ? { current: choices.power.current } : {}),
      levels: choices.power.levels.map(({ label, detail }) => ({ label, ...(detail ? { detail } : {}), selected: false })) } } : {})
  };
  try {
    localStorage.setItem(KEY + site, JSON.stringify({ ...kept, readAt: new Date().toISOString() }));
  } catch {
    // Storage full or refused: the menu reads the site again next time.
  }
}

export function knownChoices(site: string): (RelayChoices & { readAt?: string }) | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY + site) ?? "null") as (RelayChoices & { readAt?: string }) | null;
    if (!kept || !Array.isArray(kept.models)) return undefined;
    const names = (list: unknown) => Array.isArray(list) && list.every(each => typeof each?.label === "string");
    if (!names(kept.models) || (kept.power && !names(kept.power.levels))) return undefined;
    return kept;
  } catch {
    return undefined;
  }
}
