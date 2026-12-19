import type { Provider } from "../../data/schema";

const MAX_FOLDER_LENGTH = 120;

export function archiveBaseName(date: Date, provider: Provider, title: string): string {
  const yyyyMmDd = date.toISOString().slice(0, 10);
  const safeTitle = slugify(title || "conversation") || "conversation";
  return `${yyyyMmDd}_${provider}_${safeTitle}`.slice(0, MAX_FOLDER_LENGTH).replace(/[-_.]+$/, "");
}

export function safeFilename(value: string, fallback = "file"): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\.\.+/g, ".")
    .replace(/^\.+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, 120);
}

function slugify(value: string): string {
  return safeFilename(value, "conversation")
    .toLowerCase()
    .replace(/[^a-z0-9._ -]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}
