import { later, mergeRecords } from "./records";
import { getSetting, updateSetting } from "./store";
import { sites, type Site } from "./consultations";
import { agentClis, engineKinds, implicitEngines, relayEngine, type AgentCli, type Engine } from "../engines/engine";
import type { FolderHandle } from "../sync/folder";
import { syncListFile, type ListFile } from "../sync/list-file";

/**
 * The person's moteurs (docs/moteurs.md): a list in the settings, shared through moteurs.json in
 * the central base and the backup folder, like the folios. A whole engine is the unit of change:
 * the later version wins, a deletion on a tie. Each site's relay engine is there without being
 * stored; stored under its id, it is the person's renaming of it, and deleting that brings the
 * site's name back. Keys are never part of an engine: they stay on the device (engines/keys.ts);
 * an engine only says it uses one.
 */

export type EngineRecord = Engine & { updatedAt: string; deleted?: true };

const KEY = "engines";
export const ENGINES_FILE = "moteurs.json";
const ID = /^[\w:.-]{1,128}$/;
const TEXT = 120;

export async function engineRecords(): Promise<EngineRecord[]> {
  return (await getSetting<EngineRecord[]>(KEY)) ?? [];
}

const implicitId = (id: string) => implicitEngines().some(engine => engine.id === id);

/** The engines to choose from: each site's relay, as named by the person, then the person's own, by name. */
export async function listEngines(): Promise<Engine[]> {
  const records = await engineRecords();
  const byId = new Map(records.filter(record => !record.deleted).map(record => [record.id, record]));
  const own = records.filter(record => !record.deleted && !implicitId(record.id)).map(strip)
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return [...implicitEngines().map(engine => byId.has(engine.id) ? strip(byId.get(engine.id)!) : engine), ...own];
}

export async function findEngine(id: string): Promise<Engine | undefined> {
  return (await listEngines()).find(engine => engine.id === id);
}

function strip({ updatedAt: _, deleted: __, ...engine }: EngineRecord): Engine {
  if (engine.kind === "agent" && (engine.agentCli as string | undefined) === "gemini") {
    return { ...engine, agentCli: "agy" };
  }
  return engine;
}

/** An engine as it may be kept: its fields checked and cut, or undefined if it cannot run as given. */
export function cleanEngine(engine: Partial<Engine>): Engine | undefined {
  const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim().slice(0, TEXT) : undefined;
  const name = text(engine.name);
  if (typeof engine.id !== "string" || !ID.test(engine.id) || !name || !Object.hasOwn(engineKinds, engine.kind ?? "")) return undefined;
  const implicit = implicitEngines().find(each => each.id === engine.id);
  if (implicit && (engine.kind !== "relay" || engine.site !== implicit.site)) return undefined;
  const clean: Engine = { id: engine.id, name, kind: engine.kind! };
  if (clean.kind === "relay") {
    if (!engine.site || !Object.hasOwn(sites, engine.site)) return undefined;
    clean.site = engine.site;
  } else if (clean.kind === "agent") {
    const rawCli = (engine.agentCli as string | undefined) === "gemini" ? "agy" : engine.agentCli;
    if (!rawCli || !Object.hasOwn(agentClis, rawCli)) return undefined;
    clean.agentCli = rawCli as AgentCli;
    const cwd = typeof engine.agentCwd === "string" && engine.agentCwd.trim() ? engine.agentCwd.trim().slice(0, 400) : undefined;
    if (cwd) clean.agentCwd = cwd;
    if (engine.agentWrite === true) clean.agentWrite = true;
  } else {
    const url = URL.parse(engine.url ?? "");
    if (!url || !["http:", "https:"].includes(url.protocol)) return undefined;
    clean.url = url.href.replace(/\/$/, "");
  }
  const model = text(engine.model), power = text(engine.power);
  if (model) clean.model = model;
  if (power && clean.kind === "relay") clean.power = power;
  if (clean.kind === "anthropic" || (clean.kind === "openai" && engine.usesKey === true)) clean.usesKey = true;
  const price = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 1e6;
  if (clean.usesKey && engine.prices && price(engine.prices.input) && price(engine.prices.output)) clean.prices = { input: engine.prices.input, output: engine.prices.output };
  const cap = engine.monthlyTokens;
  if (clean.usesKey && typeof cap === "number" && Number.isSafeInteger(cap) && cap > 0) clean.monthlyTokens = cap;
  const tokens = engine.contextTokens;
  if (typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens > 0) clean.contextTokens = tokens;
  return clean;
}

/** Creates (no id) or changes an engine; a site's relay renamed is kept under the site's id. */
export async function saveEngine(engine: Omit<Engine, "id"> & { id?: string }): Promise<Engine> {
  const clean = cleanEngine({ ...engine, id: engine.id ?? "own:" + crypto.randomUUID() });
  if (!clean) throw new Error(
    engine.kind === "relay" ? "Vérifiez le nom et le site de ce moteur."
      : engine.kind === "agent" ? "Vérifiez le nom et l’agent CLI choisi."
      : "Vérifiez le nom et l’adresse de ce moteur (http://… ou https://…)."
  );
  await updateSetting<EngineRecord[]>(KEY, records => {
    const list = records ?? [];
    const before = list.find(record => record.id === clean.id);
    const record: EngineRecord = { ...clean, updatedAt: later(before?.updatedAt) };
    return before ? list.map(each => each.id === clean.id ? record : each) : [...list, record];
  });
  return clean;
}

/** Forgets an engine; a site's relay is not forgotten, it gets the site's name back. */
export async function deleteEngine(id: string): Promise<void> {
  await updateSetting<EngineRecord[]>(KEY, records => (records ?? []).map(record => record.id === id
    ? { id, name: record.name, kind: record.kind, ...(record.site ? { site: record.site } : {}), ...(record.url ? { url: record.url } : {}), ...(record.agentCli ? { agentCli: record.agentCli } : {}),
      updatedAt: later(record.updatedAt), deleted: true as const }
    : record));
}

/** A site's relay as the person set it, or as the site gives it. */
export async function siteEngine(site: Site): Promise<Engine> {
  return (await findEngine("relay:" + site)) ?? relayEngine(site);
}

export function mergeEngines(mine: EngineRecord[], theirs: EngineRecord[]): EngineRecord[] {
  return mergeRecords(mine, theirs);
}

/** Engine records read from a file: anything else in it is dropped. */
export function parseEngines(text: string): EngineRecord[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = (data as { moteurs?: unknown })?.moteurs;
  if (!Array.isArray(list)) return [];
  const date = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
  return list.flatMap((record: Partial<EngineRecord>) => {
    if (!record || !date(record.updatedAt)) return [];
    const clean = cleanEngine(record);
    if (!clean) return [];
    return [{ ...clean, updatedAt: record.updatedAt, ...(record.deleted === true ? { deleted: true as const } : {}) }];
  });
}

/** The file's text: records sorted by id, so that an unchanged list writes the same bytes. */
export function serializeEngines(records: EngineRecord[]): string {
  return JSON.stringify({ moteurs: [...records].sort((a, b) => a.id.localeCompare(b.id)) }, null, 2);
}

const engineList: ListFile<EngineRecord> = { key: KEY, file: ENGINES_FILE, parse: parseEngines, serialize: serializeEngines, merge: mergeEngines };

/** Brings this browser's engines and the target's moteurs.json together (see list-file.ts). */
export function syncEngineList(root: FolderHandle, target: string): Promise<void> {
  return syncListFile(root, target, engineList);
}
