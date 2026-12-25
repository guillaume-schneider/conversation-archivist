import { bytesToBase64 } from "../shared/utils";
import { localAppConfig, type LocalAppConfig } from "../platform/bridge";
import type { FolderHandle } from "./folder";
import { getSetting, setSetting } from "../data/store";

/**
 * The central base: a folder on disk shared by every browser running the extension,
 * reached through the native messaging host installed by host/install.ps1. The host only
 * reads and writes files; it is seen here as one more FolderHandle.
 */
export const HOST_NAME = "com.conversation_archivist.host";
/** Pages reach the host through the service worker, which holds the only native ports. */
export const BRIDGE_PORT = "archivist-native";
const WRITE_CHUNK = 6 * 1024 * 1024;
/** The host version that can move the base and absorb the copies sync apps make. */
export const HOST_PLACES = 2;

/** A folder the base can move to: Documents, or one a cloud service's desktop app keeps in step. */
export interface CentralPlace {
  /** folder: any other folder, such as the current one when it is none of the others. */
  kind: "documents" | "gdrive" | "onedrive" | "dropbox" | "folder";
  label: string;
  path: string;
}

export interface CentralEntry {
  folder: string;
  updatedAt: string;
  title: string;
  provider: string;
}

interface HostPort {
  onMessage: { addListener(fn: (reply: { id: number; error?: string; closed?: string }) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
  postMessage(message: Record<string, unknown>): void;
  disconnect(): void;
}

export class HostConnection {
  private next = 1;
  private readonly pending = new Map<number, { resolve(value: any): void; reject(error: Error): void }>();
  private closed?: Error;
  /** Why the bridge's native port closed, sent just before the bridge closes too. */
  private reason?: string;
  root = "";
  version = 0;

  constructor(private readonly port: HostPort) {
    port.onMessage.addListener((reply: { id: number; error?: string; closed?: string }) => {
      if (reply.closed !== undefined) {
        this.reason = reply.closed;
        return;
      }
      const waiting = this.pending.get(reply.id);
      this.pending.delete(reply.id);
      if (reply.error) waiting?.reject(new Error(reply.error));
      else waiting?.resolve(reply);
    });
    port.onDisconnect.addListener(() => {
      const lastError = typeof chrome !== "undefined" ? chrome.runtime?.lastError?.message : undefined;
      this.closed = new Error(this.reason ?? lastError ?? "Base centrale déconnectée");
      for (const waiting of this.pending.values()) waiting.reject(this.closed);
      this.pending.clear();
      if (connection && current === this) connection = undefined;
    });
  }

  request<T = Record<string, unknown>>(op: string, fields: Record<string, unknown> = {}): Promise<T> {
    if (this.closed) return Promise.reject(this.closed);
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.port.postMessage({ id, op, ...fields });
    });
  }

  close(): void {
    this.closed ??= new Error("Base centrale déconnectée");
    try {
      this.port.disconnect();
    } catch {
      // Already closed.
    }
  }
}

let connection: Promise<HostConnection | undefined> | undefined;
let current: HostConnection | undefined;
let failure = "";

let worker = false;
/** Called once by the service worker: there, ports go straight to the host. */
export function runsInServiceWorker(): void {
  worker = true;
}

/** HTTP transport used when Brinfolio runs as a standalone local web app (host/brinfolio-server.mjs). */
function httpHostPort(app: LocalAppConfig): HostPort {
  const messageListeners: ((reply: { id: number; error?: string; closed?: string }) => void)[] = [];
  const disconnectListeners: (() => void)[] = [];
  const base = (app.url ?? (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
  let disconnected = false;
  return {
    onMessage: { addListener: fn => messageListeners.push(fn) },
    onDisconnect: { addListener: fn => disconnectListeners.push(fn) },
    postMessage(message) {
      if (disconnected) return;
      const id = Number(message.id);
      void fetch(`${base}/api/host`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${app.token}` },
        body: JSON.stringify(message)
      }).then(async response => {
        const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
        const reply = response.ok ? { ...payload, id } : { id, error: String(payload.error ?? `Erreur serveur (${response.status})`) };
        messageListeners.forEach(fn => fn(reply as { id: number; error?: string }));
      }).catch(error => {
        const msg = error instanceof Error ? error.message : String(error);
        messageListeners.forEach(fn => fn({ id, error: "Serveur local inaccessible : " + msg }));
      });
    },
    disconnect() {
      if (disconnected) return;
      disconnected = true;
      disconnectListeners.forEach(fn => fn());
    }
  };
}

function openPort(): HostPort | undefined {
  const app = localAppConfig();
  if (app) return httpHostPort(app);
  if (typeof chrome === "undefined") return undefined;
  if (worker) return chrome.runtime.connectNative?.(HOST_NAME);
  return chrome.runtime?.connect ? chrome.runtime.connect({ name: BRIDGE_PORT }) : undefined;
}

/** A connection of its own, to close once done (the service worker checking the host is there). */
export async function openHost(): Promise<HostConnection> {
  const port = openPort();
  if (!port) throw new Error("autorisation manquante");
  const host = new HostConnection(port);
  try {
    const hello = await Promise.race([
      host.request<{ root: string; version: number }>("hello"),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("pas de réponse")), 5000))
    ]);
    host.root = hello.root;
    host.version = hello.version;
    return host;
  } catch (error) {
    host.close();
    throw error;
  }
}

/**
 * Set aside in this browser (« Changer de base » chose a folder of its own, or no copy):
 * the host stays installed, the archives are no longer synced with it.
 */
export async function centralPaused(): Promise<boolean> {
  return (await getSetting<boolean>("centralPaused").catch(() => false)) === true;
}

export function pauseCentral(paused: boolean): Promise<void> {
  return setSetting("centralPaused", paused || undefined);
}

/** The base, if it is installed, answers, and is the one this browser uses. */
export async function connectCentral(): Promise<HostConnection | undefined> {
  return (await centralPaused()) ? undefined : connectHost();
}

/** The host, if it is installed and answers, used or not; one connection per page. */
export function connectHost(): Promise<HostConnection | undefined> {
  connection ??= (async () => {
    try {
      const host = await openHost();
      current = host;
      failure = "";
      return host;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      connection = undefined;
      return undefined;
    }
  })();
  return connection;
}

/** Why the last connection attempt failed ("Specified native messaging host not found." when not installed). */
export function centralFailure(): string {
  return failure;
}

export async function readIndex(host: HostConnection): Promise<Record<string, CentralEntry>> {
  return (await host.request<{ index: Record<string, CentralEntry> }>("index")).index;
}

export async function centralPlaces(host: HostConnection): Promise<CentralPlace[]> {
  return (await host.request<{ places: CentralPlace[] }>("places")).places;
}

/** Windows' folder chooser, opened by the host; "" when closed without a choice. */
export async function browseFolder(host: HostConnection): Promise<string> {
  return (await host.request<{ path: string }>("browse")).path;
}

/** Moves the base for every browser of this computer; the old folder stays on disk. */
export async function moveCentral(host: HostConnection, path: string): Promise<string> {
  host.root = (await host.request<{ root: string }>("setRoot", { root: path })).root;
  return host.root;
}

export class CentralFolder implements FolderHandle {
  readonly kind = "directory";
  constructor(private readonly host: HostConnection, readonly name: string, private readonly path = "") {}

  private child(name: string): string {
    return this.path ? this.path + "/" + name : name;
  }

  private async list(path: string) {
    return (await this.host.request<{ entries: { name: string; kind: "file" | "directory" }[] | null }>("list", { path })).entries;
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<CentralFolder> {
    const path = this.child(name);
    if (!options?.create && (await this.list(this.path))?.find(entry => entry.name === name)?.kind !== "directory") {
      throw new DOMException(name + " introuvable", "NotFoundError");
    }
    return new CentralFolder(this.host, name, path);
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const path = this.child(name);
    if (!options?.create && (await this.list(this.path))?.find(entry => entry.name === name)?.kind !== "file") {
      throw new DOMException(name + " introuvable", "NotFoundError");
    }
    const host = this.host;
    return {
      kind: "file" as const,
      name,
      async getFile(): Promise<File> {
        const parts: Uint8Array[] = [];
        let offset = 0;
        for (;;) {
          const chunk = await host.request<{ data: string; size: number; next: number }>("read", { path, offset });
          parts.push(Uint8Array.from(atob(chunk.data), char => char.charCodeAt(0)));
          offset = chunk.next;
          if (offset >= chunk.size) break;
        }
        return new File(parts as BlobPart[], name);
      },
      async createWritable() {
        const parts: (BufferSource | string)[] = [];
        return {
          write: async (data: BufferSource | string) => { parts.push(data); },
          close: async () => {
            const bytes = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
            let offset = 0;
            do {
              const end = Math.min(bytes.length, offset + WRITE_CHUNK);
              await host.request("write", { path, data: bytesToBase64(bytes.subarray(offset, end)), append: offset > 0, final: end >= bytes.length });
              offset = end;
            } while (offset < bytes.length);
          }
        };
      }
    };
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    await this.host.request("remove", { path: this.child(name), recursive: Boolean(options?.recursive) });
  }

  async *values() {
    for (const entry of (await this.list(this.path)) ?? []) {
      yield entry.kind === "directory" ? new CentralFolder(this.host, entry.name, this.child(entry.name)) : await this.getFileHandle(entry.name);
    }
  }

  async queryPermission(): Promise<"granted"> {
    return "granted";
  }

  async requestPermission(): Promise<"granted"> {
    return "granted";
  }
}
