/**
 * What the list of conversations shows on each row, as the person sets it in « Paramètres »:
 * kept for this browser, like the theme, and followed by every open archives page.
 */
export interface ListPrefs {
  /** The site (ChatGPT, Claude, Gemini). */
  provider: boolean;
  /** The folder's name; its colour stays on the row's edge. */
  folder: boolean;
  tags: boolean;
  /** How many messages. */
  messages: boolean;
  /** How many images and files. */
  media: boolean;
  /** Its size. */
  size: boolean;
  /** When it was last updated, and when it was first archived. */
  updated: boolean;
  created: boolean;
  /** The link to the conversation on its site. */
  source: boolean;
  /** The passages a search found, under the conversation. */
  excerpts: boolean;
  /** The row's buttons: always, or when the row is pointed at (or holds the focus). */
  actions: "always" | "hover";
  /** Rows as they are, or tighter. */
  density: "comfortable" | "compact";
  /** The order of the list, when no search sorts it by what it found. */
  sort: ListSort;
}

export type ListSort = "updated" | "created" | "title" | "size" | "provider";

export type ListShow = Exclude<keyof ListPrefs, "actions" | "density" | "sort">;

export const LIST_DEFAULTS: ListPrefs = {
  provider: true, folder: true, tags: true, messages: true, media: true, size: true, updated: true, created: true, source: true, excerpts: true,
  actions: "always", density: "comfortable", sort: "updated"
};

/** The switches of « Paramètres », in the order of a row. */
export const LIST_SHOWN: { key: ListShow; label: string }[] = [
  { key: "provider", label: "Site" },
  { key: "folder", label: "Dossier" },
  { key: "tags", label: "Tags" },
  { key: "messages", label: "Nombre de messages" },
  { key: "media", label: "Images et fichiers" },
  { key: "size", label: "Taille" },
  { key: "updated", label: "Date de mise à jour" },
  { key: "created", label: "Date de création" },
  { key: "source", label: "Lien vers la conversation d’origine" },
  { key: "excerpts", label: "Extraits trouvés par la recherche" }
];

/** The orders of « Trier par ». */
export const LIST_SORTS: { key: ListSort; label: string }[] = [
  { key: "updated", label: "Dernière mise à jour" },
  { key: "created", label: "Date de création" },
  { key: "title", label: "Titre" },
  { key: "size", label: "Taille" },
  { key: "provider", label: "Site" }
];

/** The conversations in the chosen order: the latest first by date, the largest first by size,
 *  alphabetical by title, and by site then latest update. */
export function sortSummaries<T extends { title: string; provider: string; sizeBytes: number; createdAt: string; updatedAt: string }>(items: T[], sort: ListSort, siteName: (provider: string) => string = provider => provider): T[] {
  const latest = (a: T, b: T) => b.updatedAt.localeCompare(a.updatedAt);
  const order: Record<ListSort, (a: T, b: T) => number> = {
    updated: latest,
    created: (a, b) => b.createdAt.localeCompare(a.createdAt) || latest(a, b),
    title: (a, b) => a.title.localeCompare(b.title, "fr", { numeric: true, sensitivity: "base" }) || latest(a, b),
    size: (a, b) => b.sizeBytes - a.sizeBytes || latest(a, b),
    provider: (a, b) => siteName(a.provider).localeCompare(siteName(b.provider), "fr") || latest(a, b)
  };
  return [...items].sort(order[sort]);
}

export const LIST_KEY = "archivist.list";

export function listPrefs(): ListPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(LIST_KEY) ?? "{}") as Partial<Record<keyof ListPrefs, unknown>>;
    const prefs = { ...LIST_DEFAULTS };
    for (const { key } of LIST_SHOWN) if (typeof saved[key] === "boolean") prefs[key] = saved[key] as boolean;
    if (saved.actions === "hover") prefs.actions = "hover";
    if (saved.density === "compact") prefs.density = "compact";
    if (LIST_SORTS.some(each => each.key === saved.sort)) prefs.sort = saved.sort as ListSort;
    return prefs;
  } catch {
    return { ...LIST_DEFAULTS };
  }
}

/** Saves the choices; those left as they come are not written, so that new defaults reach them. */
export function saveListPrefs(prefs: ListPrefs): void {
  const changed = Object.fromEntries(Object.entries(prefs).filter(([key, value]) => LIST_DEFAULTS[key as keyof ListPrefs] !== value));
  try {
    if (Object.keys(changed).length) localStorage.setItem(LIST_KEY, JSON.stringify(changed));
    else localStorage.removeItem(LIST_KEY);
  } catch {}
}
