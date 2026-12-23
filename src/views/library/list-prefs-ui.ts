import { LIST_DEFAULTS, LIST_KEY, LIST_SHOWN, LIST_SORTS, listPrefs, saveListPrefs, type ListPrefs, type ListSort } from "./list-prefs";
import { settingRow, settingSwitch } from "./settings-rows";

export interface ListPrefsUi {
  get(): ListPrefs;
  set(prefs: ListPrefs): void;
  show(): void;
  apply(): void;
}

/**
 * « Liste des conversations » in « Paramètres → Affichage »: wires the row switches,
 * sort/actions/density selects, reset button, and cross-tab `storage` synchronization.
 */
export function initListPrefsUi(
  byId: (id: string) => HTMLElement,
  list: HTMLElement,
  onChange: () => void
): ListPrefsUi {
  let shownPrefs: ListPrefs = listPrefs();

  const apply = (): void => {
    list.classList.toggle("actions-hover", shownPrefs.actions === "hover");
    list.classList.toggle("compact", shownPrefs.density === "compact");
  };

  const show = (): void => {
    const box = byId("list-shown");
    if (!box.childElementCount) {
      box.replaceChildren(...LIST_SHOWN.map(({ key, label }) => {
        const input = document.createElement("input");
        input.dataset.pref = key;
        input.addEventListener("change", () => set({ ...shownPrefs, [key]: input.checked }));
        return settingRow({ label, control: settingSwitch(input) });
      }));
    }
    for (const input of box.querySelectorAll<HTMLInputElement>("input[data-pref]")) {
      input.checked = shownPrefs[input.dataset.pref as keyof ListPrefs] === true;
    }
    (byId("list-actions") as HTMLSelectElement).value = shownPrefs.actions;
    (byId("list-density") as HTMLSelectElement).value = shownPrefs.density;
    const sort = byId("list-sort") as HTMLSelectElement;
    if (!sort.options.length) {
      sort.append(...LIST_SORTS.map(({ key, label }) => new Option(label, key)));
    }
    sort.value = shownPrefs.sort;
    (byId("list-reset") as HTMLButtonElement).disabled = JSON.stringify(shownPrefs) === JSON.stringify(LIST_DEFAULTS);
  };

  const set = (prefs: ListPrefs): void => {
    shownPrefs = prefs;
    saveListPrefs(prefs);
    show();
    apply();
    onChange();
  };

  byId("list-actions").addEventListener("change", event =>
    set({ ...shownPrefs, actions: (event.target as HTMLSelectElement).value === "hover" ? "hover" : "always" }));
  byId("list-density").addEventListener("change", event =>
    set({ ...shownPrefs, density: (event.target as HTMLSelectElement).value === "compact" ? "compact" : "comfortable" }));
  byId("list-sort").addEventListener("change", event => {
    const value = (event.target as HTMLSelectElement).value as ListSort;
    set({ ...shownPrefs, sort: LIST_SORTS.some(each => each.key === value) ? value : "updated" });
  });
  byId("list-reset").addEventListener("click", () => set({ ...LIST_DEFAULTS }));

  // Chosen in another archives page: followed here.
  addEventListener("storage", event => {
    if (event.key !== LIST_KEY && event.key !== null) return;
    shownPrefs = listPrefs();
    show();
    apply();
    onChange();
  });

  show();
  apply();

  return { get: () => shownPrefs, set, show, apply };
}
