/**
 * The icons of « Changer de base »: each service's own mark, so that it is found at a glance,
 * and plain line icons for the places on this computer. Static markup, never built from data.
 */
const line = (paths: string) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>";

const ICONS: Record<string, string> = {
  documents: line('<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M3.5 10.5h17"/>'),
  folder: line('<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5h5"/>'),
  downloads: line('<path d="M12 4v10M7.5 9.5 12 14l4.5-4.5"/><path d="M4.5 15v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V15"/>'),
  none: line('<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M4.5 19.5l15-15"/>'),
  gdrive:
    '<svg viewBox="0 0 87.3 78" aria-hidden="true">' +
    '<path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/>' +
    '<path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z" fill="#00ac47"/>' +
    '<path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335"/>' +
    '<path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d"/>' +
    '<path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc"/>' +
    '<path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/>' +
    "</svg>",
  onedrive:
    '<svg viewBox="0 0 32 22" aria-hidden="true">' +
    '<path d="M12.2 6.6a8.2 8.2 0 0 1 14 3.6A5.9 5.9 0 0 1 26.7 22H12.4z" fill="#0364b8"/>' +
    '<path d="M12.2 6.6A6.9 6.9 0 0 0 1.6 12.4L12.4 22l8.7-9.6z" fill="#0078d4"/>' +
    '<path d="M26.2 10.2A5.9 5.9 0 0 1 26.7 22H12.4l8.7-9.6 5.1-2.2z" fill="#1490df"/>' +
    '<path d="M1.6 12.4A5 5 0 0 0 5.4 22h21.3L12.4 13.6z" fill="#28a8ea"/>' +
    "</svg>",
  dropbox:
    '<svg viewBox="0 0 43 40" aria-hidden="true"><path fill="#0061ff" d="M12.5 0 0 8.1l8.6 6.9 12.6-7.8L12.5 0zM0 21.9 12.5 30l8.7-7.2-12.6-7.8L0 21.9zm21.2.9 8.7 7.2 12.5-8.1-8.6-6.9-12.6 7.8zm21.3-14.7L30 0l-8.8 7.2 12.6 7.8 8.6-6.9zM21.3 24.4l-8.8 7.2-3.7-2.5v2.8L21.3 39l12.5-7.1v-2.8l-3.8 2.5-8.7-7.2z"/></svg>'
};

/** Puts `kind`'s icon first in a place's button, replacing the one it had. */
export function setPlaceIcon(button: HTMLElement, kind: string): void {
  let icon = button.querySelector<HTMLElement>(".place-icon");
  if (!icon) {
    icon = document.createElement("span");
    icon.className = "place-icon";
    button.prepend(icon);
  }
  if (icon.dataset.kind === kind) return;
  icon.dataset.kind = kind;
  icon.innerHTML = ICONS[kind] ?? ICONS.folder!;
}

/** The kind of a base's folder from its path: a synced app's folder shows that app's icon. */
export function placeKindOf(path: string): string {
  const parts = path.split(/[\\/]+/).map(part => part.toLowerCase());
  if (parts.some(part => part === "google drive" || part === "googledrive" || part === "my drive" || part === "mon drive")) return "gdrive";
  if (parts.some(part => part === "onedrive" || part.startsWith("onedrive -") || part.startsWith("onedrive-"))) return "onedrive";
  if (parts.some(part => part === "dropbox" || part.startsWith("dropbox ("))) return "dropbox";
  return parts.at(-2) === "documents" ? "documents" : "folder";
}
