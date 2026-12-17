export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + " o";
  const units = ["Ko", "Mo", "Go"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return value.toLocaleString("fr-FR", { maximumFractionDigits: value < 10 ? 1 : 0 }) + " " + units[unit];
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

export function plural(count: number, word: string): string {
  return count + " " + word + (count > 1 ? "s" : "");
}
