import { CentralFolder, connectCentral, HOST_PLACES, readIndex, type CentralEntry, type HostConnection } from "./central";
import type { FolderHandle } from "./folder";
import { openDriveRoot } from "./gdrive";
import { getSetting, setSetting } from "../data/store";

/**
 * A base the library syncs with both ways, shared by every browser that uses it: the folder
 * of the program installed on this computer (host/), or Google Drive reached through its API.
 * Each conversation has a subfolder; the index says which, and at which version.
 */
export interface SharedBase {
  /** Names the base in the sync records: another base, everything is compared again. */
  id: string;
  /** Shown in reports. */
  label: string;
  root: FolderHandle;
  index(): Promise<Record<string, CentralEntry>>;
  indexSet(key: string, entry: CentralEntry): Promise<void>;
  indexRemove(key: string): Promise<void>;
  /** The subfolders holding a conversation.json, when the base can tell in one request; otherwise each is looked at. */
  present?(): Promise<Set<string>>;
  /** Copies of conversation.json that a sync app left beside it, to merge. */
  copies?(): Promise<string[]>;
}

/** A base in the cloud chosen in « Changer de base »; none: the program's, if installed. */
export type RemoteKind = "gdrive";

export async function remoteBase(): Promise<RemoteKind | undefined> {
  return (await getSetting<RemoteKind>("remoteBase").catch(() => undefined)) ?? undefined;
}

export function setRemoteBase(kind: RemoteKind | undefined): Promise<void> {
  return setSetting("remoteBase", kind);
}

export function hostBase(host: HostConnection): SharedBase {
  return {
    id: "central:" + host.root,
    label: host.root,
    root: new CentralFolder(host, host.root),
    index: () => readIndex(host),
    indexSet: async (key, entry) => { await host.request("indexSet", { key, entry }); },
    indexRemove: async key => { await host.request("indexRemove", { key }); },
    ...(host.version >= HOST_PLACES ? { copies: async () => (await host.request<{ copies: string[] }>("copies")).copies } : {})
  };
}

export async function driveBase(): Promise<SharedBase> {
  const root = await openDriveRoot();
  return {
    id: "gdrive:" + root.id,
    label: "Google Drive",
    root,
    index: () => root.index(),
    indexSet: (key, entry) => root.indexSet(key, entry),
    indexRemove: key => root.indexRemove(key),
    present: () => root.present()
  };
}

/** The base this browser uses; undefined without one (the backup folder, or no copy). Drive may throw: signed out. */
export async function connectBase(): Promise<SharedBase | undefined> {
  if (await remoteBase() === "gdrive") return driveBase();
  const host = await connectCentral();
  return host ? hostBase(host) : undefined;
}

/** Whether a shared base is in use, without signing in or opening anything new. */
export async function baseInUse(): Promise<boolean> {
  return (await remoteBase()) !== undefined || Boolean(await connectCentral());
}
