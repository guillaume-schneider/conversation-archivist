import { diagnosticsToMarkdown } from "../diagnostics/extraction-report";
import type { ConversationArchive } from "../shared/schema";
import { exportHtml } from "./html-exporter";
import { exportJson } from "./json-exporter";
import { exportMarkdown } from "./markdown-exporter";
import { collectAssets, offlineHtml } from "./offline-assets";

interface ZipEntry {
  path: string;
  data: Uint8Array;
}

const encoder = new TextEncoder();

export async function exportZip(archive: ConversationArchive, rootName: string, offline = false): Promise<Uint8Array> {
  const root = rootName.replace(/\/+$/, "");
  const assets = offline ? await collectAssets(archive) : [];
  const entries: ZipEntry[] = [
    ...assets.map(asset => ({ path: root + "/" + asset.path, data: asset.data })),
    textEntry(`${root}/conversation.json`, exportJson(archive)),
    textEntry(`${root}/conversation.md`, exportMarkdown(archive)),
    textEntry(`${root}/conversation.html`, offline ? offlineHtml(archive) : exportHtml(archive)),
    textEntry(`${root}/metadata.json`, JSON.stringify(archive.conversation, null, 2)),
    textEntry(`${root}/sources.json`, JSON.stringify(archive.sources, null, 2)),
    textEntry(`${root}/attachments.json`, JSON.stringify(archive.attachments, null, 2)),
    textEntry(`${root}/artifacts.json`, JSON.stringify(archive.artifacts, null, 2)),
    textEntry(`${root}/extraction-report.json`, JSON.stringify(archive.diagnostics, null, 2)),
    textEntry(`${root}/extraction-report.md`, diagnosticsToMarkdown(archive.diagnostics)),
    textEntry(`${root}/raw/page-metadata.json`, JSON.stringify({ title: document.title, url: location.href }, null, 2)),
    ...archive.messages.map((message) =>
      textEntry(`${root}/raw/messages/${message.id}.html`, message.rawHtml ?? message.html)
    )
  ];
  return writeStoredZip(entries);
}

function textEntry(path: string, text: string): ZipEntry {
  return { path, data: encoder.encode(text) };
}

function writeStoredZip(entries: ZipEntry[]): Uint8Array {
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
      name,
      entry.data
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
    fileRecords.push(local);
    centralRecords.push(central);
    offset += local.length;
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

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
