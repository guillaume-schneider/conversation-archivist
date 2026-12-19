import { bytesToBase64 } from "../shared/utils";
import type { FolderHandle } from "./folder";
import { getSetting, setSetting } from "../data/store";

/**
 * The backup folder where pages may not write to disk (Brave): files are saved through the
 * extension's downloads into Downloads/Conversation Archivist/, overwriting older copies.
 *
 * Downloads can be written but not read back, so an index (path → download id) records what
 * this folder holds. Each path keeps one entry in the browser's download list: the previous
 * entry is erased from the list (not from disk) when the file is written again, which also
 * leaves exactly one id able to delete the file later.
 */
export const DOWNLOADS_ROOT = "Conversation Archivist";
const INDEX = "downloadsIndex";
const TEXT_TYPES: Record<string, string> = {
  md: "text/markdown;charset=utf-8", html: "text/html;charset=utf-8", json: "application/json;charset=utf-8"
};

export function downloadsAvailable(): boolean {
  return typeof chrome !== "undefined" && typeof chrome.downloads?.download === "function";
}

class DownloadIndex {
  private constructor(private readonly paths: Map<string, number>) {}

  static async load(): Promise<DownloadIndex> {
    return new DownloadIndex(new Map(Object.entries(await getSetting<Record<string, number>>(INDEX) ?? {})));
  }

  get(path: string) {
    return this.paths.get(path);
  }

  async set(path: string, id: number | undefined) {
    if (id === undefined) this.paths.delete(path);
    else this.paths.set(path, id);
    await setSetting(INDEX, Object.fromEntries(this.paths));
  }

  /** Paths at or below `prefix`. */
  under(prefix: string): string[] {
    return [...this.paths.keys()].filter(path => path === prefix || path.startsWith(prefix + "/"));
  }
}

export async function clearDownloadsIndex(): Promise<void> {
  await setSetting(INDEX, undefined);
}

export async function openDownloadsFolder(): Promise<FolderHandle> {
  return new DownloadsFolder("Téléchargements/" + DOWNLOADS_ROOT, DOWNLOADS_ROOT, await DownloadIndex.load());
}

class DownloadsFolder implements FolderHandle {
  readonly kind = "directory";
  constructor(readonly name: string, private readonly path: string, private readonly index: DownloadIndex) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FolderHandle> {
    const path = this.path + "/" + name;
    if (!options?.create && !this.index.under(path).length) throw new DOMException(name + " introuvable", "NotFoundError");
    return new DownloadsFolder(name, path, this.index);
  }

  async getFileHandle(name: string, options?: { create?: boolean }) {
    const path = this.path + "/" + name;
    if (!options?.create && this.index.get(path) === undefined) throw new DOMException(name + " introuvable", "NotFoundError");
    const index = this.index;
    return {
      kind: "file" as const,
      name,
      async getFile(): Promise<File> {
        throw new DOMException("Les copies dans Téléchargements ne se relisent pas.", "NotAllowedError");
      },
      async createWritable() {
        const parts: (BufferSource | string)[] = [];
        return {
          write: async (data: BufferSource | string) => { parts.push(data); },
          close: async () => {
            const blob = new Blob(parts as BlobPart[]);
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const type = TEXT_TYPES[name.split(".").pop() ?? ""] ?? "application/octet-stream";
            const previous = index.get(path);
            if (previous !== undefined) await chrome.downloads.erase({ id: previous }).catch(() => undefined);
            const id = await chrome.downloads.download({
              url: "data:" + type + ";base64," + bytesToBase64(bytes),
              filename: path,
              conflictAction: "overwrite",
              saveAs: false
            });
            await index.set(path, id);
            await finished(id);
          }
        };
      }
    };
  }

  async removeEntry(name: string): Promise<void> {
    for (const path of this.index.under(this.path + "/" + name)) {
      const id = this.index.get(path)!;
      await chrome.downloads.removeFile(id).catch(() => undefined); // Already moved or deleted by hand.
      await chrome.downloads.erase({ id }).catch(() => undefined);
      await this.index.set(path, undefined);
    }
  }

  async *values() {
    const seen = new Set<string>();
    for (const path of this.index.under(this.path)) {
      const rest = path.slice(this.path.length + 1);
      if (!rest) continue;
      const [name, ...deeper] = rest.split("/");
      if (seen.has(name!)) continue;
      seen.add(name!);
      yield deeper.length ? await this.getDirectoryHandle(name!) : await this.getFileHandle(name!);
    }
  }

  async queryPermission(): Promise<"granted"> {
    return "granted";
  }

  async requestPermission(): Promise<"granted"> {
    return "granted";
  }
}

/** Waits for a download to land on disk. */
function finished(id: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: Error) => {
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(listener);
      if (error) reject(error);
      else resolve();
    };
    const check = (state: string | undefined, reason?: string) => {
      if (state === "complete") done();
      else if (state === "interrupted") done(new Error("Téléchargement interrompu" + (reason ? " (" + reason + ")" : "")));
    };
    const listener = (delta: chrome.downloads.DownloadDelta) => {
      if (delta.id === id) check(delta.state?.current, delta.error?.current);
    };
    const timer = setTimeout(() => done(new Error("Téléchargement en attente : vérifiez la liste des téléchargements du navigateur")), 30_000);
    chrome.downloads.onChanged.addListener(listener);
    void chrome.downloads.search({ id }).then(([item]) => check(item?.state, item?.error));
  });
}
