import { diagnosticsToMarkdown } from "../../capture/extraction-report";
import type { ConversationArchive } from "../../data/schema";
import { exportHtml } from "./html-exporter";
import { exportJson } from "./json-exporter";
import { exportMarkdown } from "./markdown-exporter";
import { collectAssets, offlineHtml, type Asset } from "./offline-assets";
import type { PartialExcerpt } from "./partial-export";

export interface ZipEntry {
  path: string;
  data: Uint8Array;
}

const encoder = new TextEncoder();

/**
 * `offline` downloads the attachments into the ZIP; `stored` supplies them instead, already
 * fetched (the library's copies, whose attachments carry their localPath).
 */
export async function exportZip(
  archive: ConversationArchive, rootName: string, offline = false, stored?: Asset[], capturePreviews = false, extra: ZipEntry[] = [], excerpt?: PartialExcerpt
): Promise<Uint8Array> {
  return writeStoredZip([...await zipEntries(archive, rootName, offline, stored, capturePreviews, excerpt), ...extra]);
}

/** The entries of one conversation's ZIP, under `rootName`: several fit in one ZIP. */
export async function zipEntries(archive: ConversationArchive, rootName: string, offline = false, stored?: Asset[], capturePreviews = false, excerpt?: PartialExcerpt): Promise<ZipEntry[]> {
  const root = rootName.replace(/\/+$/, "");
  const assets = stored ?? (offline ? await collectAssets(archive, capturePreviews) : []);
  offline ||= Boolean(stored);
  const entries: ZipEntry[] = [
    ...assets.map(asset => ({ path: root + "/" + asset.path, data: asset.data })),
    textEntry(`${root}/conversation.json`, exportJson(archive, excerpt)),
    textEntry(`${root}/conversation.md`, exportMarkdown(archive, excerpt)),
    textEntry(`${root}/conversation.html`, offline ? offlineHtml(archive, excerpt) : exportHtml(archive, excerpt)),
    textEntry(`${root}/metadata.json`, JSON.stringify(archive.conversation, null, 2)),
    textEntry(`${root}/sources.json`, JSON.stringify(archive.sources, null, 2)),
    textEntry(`${root}/attachments.json`, JSON.stringify(archive.attachments, null, 2)),
    textEntry(`${root}/artifacts.json`, JSON.stringify(archive.artifacts, null, 2)),
    textEntry(`${root}/extraction-report.json`, JSON.stringify(archive.diagnostics, null, 2)),
    textEntry(`${root}/extraction-report.md`, diagnosticsToMarkdown(archive.diagnostics)),
    textEntry(`${root}/raw/page-metadata.json`, JSON.stringify({ title: archive.conversation.title, url: archive.conversation.url }, null, 2)),
    ...archive.messages.map((message) =>
      textEntry(`${root}/raw/messages/${message.id}.html`, message.rawHtml ?? message.html)
    )
  ];
  return entries;
}

export function textEntry(path: string, text: string): ZipEntry {
  return { path, data: encoder.encode(text) };
}

export function writeStoredZip(entries: ZipEntry[]): Uint8Array {
  const fileRecords: Uint8Array[] = [];
  const centralRecords: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.path);
    const crc = crc32(entry.data);
    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(name.length),
      u16(0),
      name
    ]);
    const central = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name
    ]);
    fileRecords.push(local, entry.data);
    centralRecords.push(central);
    offset += local.length + entry.data.length;
  }
  const centralStart = offset;
  const central = concat(centralRecords);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(central.length),
    u32(centralStart),
    u16(0)
  ]);
  return concat([...fileRecords, central, end]);
}

function u16(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >> 8) & 0xff]);
}

function u32(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >> 24) & 0xff]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  return value;
});

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < data.length; index++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ data[index]!) & 0xff]!;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
