/** Light, dark or the system's choice: kept for every page of the extension (same origin). */
export type Theme = "auto" | "light" | "dark";

const KEY = "archivist.theme";
export const themeLabels: Record<Theme, string> = { auto: "Automatique", light: "Clair", dark: "Sombre" };

export function savedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "auto";
  } catch {
    return "auto";
  }
}

/** Sets the page's color scheme; the stylesheets pick their colors with light-dark(). */
export function applyTheme(theme: Theme = savedTheme()): void {
  if (theme === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: Theme): void {
  try {
    if (theme === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {}
  applyTheme(theme);
}

/** Follows a choice made in another open page of the extension. */
export function followTheme(changed?: (theme: Theme) => void): void {
  applyTheme();
  addEventListener("storage", event => {
    if (event.key !== KEY && event.key !== null) return;
    applyTheme();
    changed?.(savedTheme());
  });
}
