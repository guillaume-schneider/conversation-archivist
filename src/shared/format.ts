import { currentLocale, intlLocale } from "./i18n";

export function formatBytes(bytes: number): string {
  const en = currentLocale() === "en";
  if (bytes < 1024) return bytes + (en ? " B" : " o");
  const units = en ? ["KB", "MB", "GB"] : ["Ko", "Mo", "Go"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return value.toLocaleString(intlLocale(), { maximumFractionDigits: value < 10 ? 1 : 0 }) + " " + units[unit];
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" });
}

export function plural(count: number, word: string): string {
  return count + " " + word + (count > 1 ? "s" : "");
}
