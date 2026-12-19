import type { CentralEntry } from "./central";
import type { FolderHandle } from "./folder";
import { getSetting, setSetting } from "../data/store";

/** Set by the build from the GOOGLE_CLIENT_ID environment variable, if given. */
declare const __GOOGLE_CLIENT_ID__: string | undefined;

/**
 * Google Drive, reached straight through its API: no program to install. The extension
 * signs in with the Google window (chrome.identity, in every Chromium browser) and only
 * sees the files it created itself (the drive.file scope), in « Conversation Archivist »
 * at the top of My Drive. Every browser and computer signed in to the same account shares it.
 *
 * Sign-in needs the extension's OAuth client ID (« Application Web »), whose redirect URIs list
 * https://<extension id>.chromiumapp.org/. It ships with the extension: people only sign in.
 * The author creates it once in Google Cloud (see the README) and writes it below.
 */
const BUILT_IN_CLIENT_ID = "504093107290-9gak7ajqbaqr1annbnuc1rneaa9ngn95.apps.googleusercontent.com";
export const GOOGLE_CLIENT_ID = (typeof __GOOGLE_CLIENT_ID__ === "string" ? __GOOGLE_CLIENT_ID__ : "") || BUILT_IN_CLIENT_ID;
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
/** The offscreen document cannot sign in: it asks the service worker for a token. */
export const DRIVE_TOKEN_REQUEST = "ARCHIVIST_DRIVE_TOKEN";
export const DRIVE_FOLDER = "Conversation Archivist";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_TYPE = "application/vnd.google-apps.folder";

/** Where Google sends the browser back after sign-in: one of the client's redirect URIs. */
export function driveRedirectUrl(): string {
  return typeof chrome !== "undefined" && typeof chrome.identity?.getRedirectURL === "function" ? chrome.identity.getRedirectURL() : "";
}

interface DriveAuth {
  token: string;
  expires: number;
  /** A silent sign-in was refused: only a click can sign in again. */
  failed?: boolean;
}

export async function driveSignedIn(): Promise<boolean> {
  const auth = await getSetting<DriveAuth>("driveAuth").catch(() => undefined);
  return Boolean(auth && !auth.failed);
}

/** Forgets the token; the files stay in Drive. */
export async function forgetDrive(): Promise<void> {
  await setSetting("driveAuth", undefined);
  await setSetting("driveRoot", undefined);
}

let signingIn: Promise<string> | undefined;

/** The Google window (or, silent, its answer without a window when Google needs no click). */
async function signIn(interactive: boolean): Promise<string> {
  const clientId = GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("La connexion à Google Drive n’est pas encore disponible dans cette version de l’extension");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: driveRedirectUrl(),
    response_type: "token",
    scope: DRIVE_SCOPE,
    include_granted_scopes: "true",
    ...(interactive ? {} : { prompt: "none" })
  }).toString();
  let answer: string | undefined;
  try {
    answer = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive });
  } catch (error) {
    if (!interactive) await setSetting("driveAuth", { token: "", expires: 0, failed: true } satisfies DriveAuth);
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(interactive ? "Connexion à Google Drive interrompue (" + reason + ")" : "Google Drive : connexion à refaire");
  }
  const params = new URLSearchParams(new URL(answer ?? "about:blank").hash.slice(1));
  const token = params.get("access_token");
  if (!token) {
    if (!interactive) await setSetting("driveAuth", { token: "", expires: 0, failed: true } satisfies DriveAuth);
    throw new Error("Google Drive a refusé la connexion : " + (params.get("error") ?? "réponse sans jeton"));
  }
  // A minute early, so that no request starts with a token about to expire.
  const expires = Date.now() + (Number(params.get("expires_in")) || 3600) * 1000 - 60_000;
  await setSetting("driveAuth", { token, expires } satisfies DriveAuth);
  return token;
}

/**
 * A token for the API. cached: the saved one while it lasts, else a silent sign-in;
 * fresh: a silent sign-in (the saved one was refused); interactive: the Google window.
 * Where chrome.identity is missing (the offscreen document), the service worker signs in.
 */
export async function driveToken(mode: "cached" | "fresh" | "interactive" = "cached"): Promise<string> {
  if (mode === "cached") {
    const auth = await getSetting<DriveAuth>("driveAuth").catch(() => undefined);
    if (auth?.token && auth.expires > Date.now()) return auth.token;
  }
  if (typeof chrome !== "undefined" && typeof chrome.identity?.launchWebAuthFlow === "function") {
    if (mode === "interactive") return signIn(true);
    signingIn ??= signIn(false).finally(() => { signingIn = undefined; });
    return signingIn;
  }
  const reply = await chrome.runtime.sendMessage({ type: DRIVE_TOKEN_REQUEST, fresh: mode !== "cached" }) as { token?: string; error?: string } | undefined;
  if (!reply?.token) throw new Error(reply?.error ?? "Google Drive : connexion à refaire");
  return reply.token;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  appProperties?: Record<string, string>;
  parents?: string[];
}

const quote = (value: string) => "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";

/** The REST calls the base needs; retried on Google's rate limits, signed in again once on 401. */
export class Drive {
  async call(url: string, init: RequestInit = {}): Promise<Response> {
    let mode: "cached" | "fresh" = "cached";
    for (let attempt = 0; ; attempt++) {
      const token = await driveToken(mode);
      const response = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: "Bearer " + token } });
      if (response.ok) return response;
      if (response.status === 401 && mode === "cached") {
        mode = "fresh";
        continue;
      }
      const retry = response.status === 429 || response.status >= 500 || (response.status === 403 && /rate|quota/i.test(await response.clone().text()));
      if (retry && attempt < 4) {
        await new Promise(done => setTimeout(done, 500 * 2 ** attempt));
        continue;
      }
      let reason = response.statusText;
      try {
        reason = (await response.json() as { error?: { message?: string } }).error?.message ?? reason;
      } catch {
        // Not JSON.
      }
      throw new Error("Google Drive : " + (reason || "erreur " + response.status));
    }
  }

  async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    return (await this.call(url, init)).json() as Promise<T>;
  }

  async find(query: string, fields = "id,name,mimeType,appProperties"): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let page = "";
    do {
      const params = new URLSearchParams({
        q: query + " and trashed=false",
        fields: "nextPageToken,files(" + fields + ")",
        orderBy: "createdTime",
        pageSize: "1000",
        spaces: "drive",
        ...(page ? { pageToken: page } : {})
      });
      const result = await this.json<{ files: DriveFile[]; nextPageToken?: string }>(API + "/files?" + params);
      files.push(...result.files);
      page = result.nextPageToken ?? "";
    } while (page);
    return files;
  }

  children(folderId: string): Promise<DriveFile[]> {
    return this.find(quote(folderId) + " in parents");
  }

  createFolder(name: string, parent: string, appProperties?: Record<string, string>): Promise<DriveFile> {
    return this.json<DriveFile>(API + "/files?fields=id,name,mimeType,appProperties", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, mimeType: FOLDER_TYPE, parents: [parent], ...(appProperties ? { appProperties } : {}) })
    });
  }

  /** A resumable upload, whatever the size: one request for the metadata, one for the bytes. */
  async upload(existing: string | undefined, name: string, parent: string, bytes: Blob): Promise<DriveFile> {
    const start = await this.call(
      UPLOAD + "/files" + (existing ? "/" + encodeURIComponent(existing) : "") + "?uploadType=resumable&fields=id,name,mimeType",
      {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": bytes.type || "application/octet-stream" },
        body: JSON.stringify(existing ? {} : { name, parents: [parent] })
      }
    );
    const session = start.headers.get("Location");
    if (!session) throw new Error("Google Drive : envoi refusé");
    return this.json<DriveFile>(session, { method: "PUT", body: bytes });
  }

  async download(id: string): Promise<Blob> {
    return (await this.call(API + "/files/" + encodeURIComponent(id) + "?alt=media")).blob();
  }

  async remove(id: string): Promise<void> {
    await this.call(API + "/files/" + encodeURIComponent(id), { method: "DELETE" });
  }

  setProperties(id: string, appProperties: Record<string, string | null>): Promise<DriveFile> {
    return this.json<DriveFile>(API + "/files/" + encodeURIComponent(id) + "?fields=id,name,mimeType,appProperties", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appProperties })
    });
  }

  async exists(id: string): Promise<boolean> {
    try {
      const file = await this.json<{ trashed?: boolean }>(API + "/files/" + encodeURIComponent(id) + "?fields=id,trashed");
      return !file.trashed;
    } catch {
      return false;
    }
  }
}

/**
 * A Drive folder as the sync sees folders on disk. Listings are kept for the pass and
 * updated by its own writes: each lookup would otherwise be one more request.
 */
export class DriveFolder implements FolderHandle {
  readonly kind = "directory";
  constructor(
    private readonly drive: Drive,
    readonly name: string,
    readonly id: string,
    private readonly listings: Map<string, Promise<DriveFile[]>> = new Map()
  ) {}

  private list(): Promise<DriveFile[]> {
    let listing = this.listings.get(this.id);
    if (!listing) {
      listing = this.drive.children(this.id);
      this.listings.set(this.id, listing);
      listing.catch(() => this.listings.delete(this.id));
    }
    return listing;
  }

  private async remember(change: (files: DriveFile[]) => DriveFile[]): Promise<void> {
    const files = await this.list();
    this.listings.set(this.id, Promise.resolve(change(files)));
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DriveFolder> {
    // Two computers creating it at once leave two: the older is the one.
    const found = (await this.list()).find(file => file.name === name && file.mimeType === FOLDER_TYPE);
    if (found) return new DriveFolder(this.drive, name, found.id, this.listings);
    if (!options?.create) throw new DOMException(name + " introuvable", "NotFoundError");
    const created = await this.drive.createFolder(name, this.id);
    await this.remember(files => [...files, created]);
    return new DriveFolder(this.drive, name, created.id, this.listings);
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const found = (await this.list()).find(file => file.name === name && file.mimeType !== FOLDER_TYPE);
    if (!found && !options?.create) throw new DOMException(name + " introuvable", "NotFoundError");
    const drive = this.drive;
    const folder = this;
    let id = found?.id;
    return {
      kind: "file" as const,
      name,
      async getFile(): Promise<File> {
        if (!id) throw new DOMException(name + " introuvable", "NotFoundError");
        return new File([await drive.download(id)], name);
      },
      async createWritable() {
        const parts: (BufferSource | string)[] = [];
        return {
          write: async (data: BufferSource | string) => { parts.push(data); },
          close: async () => {
            const written = await drive.upload(id, name, folder.id, new Blob(parts as BlobPart[]));
            if (!id) await folder.remember(files => [...files, written]);
            id = written.id;
          }
        };
      }
    };
  }

  async removeEntry(name: string): Promise<void> {
    for (const file of (await this.list()).filter(item => item.name === name)) await this.drive.remove(file.id);
    await this.remember(files => files.filter(file => file.name !== name));
  }

  async *values() {
    for (const file of await this.list()) {
      yield file.mimeType === FOLDER_TYPE ? new DriveFolder(this.drive, file.name, file.id, this.listings) : await this.getFileHandle(file.name);
    }
  }

  async queryPermission(): Promise<"granted"> {
    return "granted";
  }

  async requestPermission(): Promise<"granted"> {
    return "granted";
  }

  /**
   * The index, kept on each conversation's subfolder as app properties: a change is one
   * request on one folder, so two computers updating the base at once never lose an entry.
   */
  async index(): Promise<Record<string, CentralEntry>> {
    const index: Record<string, CentralEntry> = {};
    for (const file of await this.list()) {
      const props = file.appProperties;
      if (file.mimeType !== FOLDER_TYPE || !props?.archivistKey || !props.updatedAt) continue;
      const known = index[props.archivistKey];
      if (known && known.updatedAt >= props.updatedAt) continue;
      index[props.archivistKey] = { folder: file.name, updatedAt: props.updatedAt, title: props.title ?? file.name, provider: props.provider ?? "" };
    }
    return index;
  }

  /**
   * The subfolders that still hold their conversation.json, in one query for the whole base:
   * a file deleted by hand in Drive is written again by the next sync.
   */
  async present(): Promise<Set<string>> {
    const names = new Map((await this.list()).filter(file => file.mimeType === FOLDER_TYPE).map(file => [file.id, file.name]));
    const found = await this.drive.find("name=" + quote("conversation.json"), "id,parents");
    return new Set(found.flatMap(file => (file.parents ?? []).map(id => names.get(id) ?? "")).filter(Boolean));
  }

  async indexSet(key: string, entry: CentralEntry): Promise<void> {
    const folder = (await this.list()).find(file => file.name === entry.folder && file.mimeType === FOLDER_TYPE);
    if (!folder) throw new Error("dossier « " + entry.folder + " » introuvable dans Google Drive");
    const props = { archivistKey: key, updatedAt: entry.updatedAt, provider: entry.provider, title: fit("title", entry.title) };
    const updated = await this.drive.setProperties(folder.id, props);
    await this.remember(files => files.map(file => file.id === folder.id ? { ...file, appProperties: updated.appProperties ?? props } : file));
  }

  async indexRemove(key: string): Promise<void> {
    for (const folder of (await this.list()).filter(file => file.appProperties?.archivistKey === key)) {
      await this.drive.setProperties(folder.id, { archivistKey: null, updatedAt: null, provider: null, title: null });
      await this.remember(files => files.map(file => file.id === folder.id ? { ...file, appProperties: {} } : file));
    }
  }
}

/** Drive allows 124 bytes per property, its name included. */
function fit(name: string, value: string): string {
  const encoder = new TextEncoder();
  let text = value;
  while (encoder.encode(name + text).length > 124) text = text.slice(0, -1);
  return text;
}

/** « Conversation Archivist » at the top of My Drive: found again on any computer, or created. */
export async function openDriveRoot(): Promise<DriveFolder> {
  const drive = new Drive();
  const saved = await getSetting<string>("driveRoot").catch(() => undefined);
  if (saved && await drive.exists(saved)) return new DriveFolder(drive, DRIVE_FOLDER, saved);
  const query = "name=" + quote(DRIVE_FOLDER) + " and 'root' in parents and mimeType=" + quote(FOLDER_TYPE) +
    " and appProperties has { key='archivist' and value='base' }";
  const root = (await drive.find(query))[0] ?? await drive.createFolder(DRIVE_FOLDER, "root", { archivist: "base" });
  await setSetting("driveRoot", root.id);
  return new DriveFolder(drive, DRIVE_FOLDER, root.id);
}
