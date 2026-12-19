import type { FolderHandle } from "./folder";

/**
 * A folder held in memory, with the same interface as a folder on disk: an imported ZIP is
 * read through it, by the same code as the backup folder.
 */
class MemoryFile {
  readonly kind = "file";
  data: Uint8Array = new Uint8Array();
  /** A picked file, read only when asked for (images can be large). */
  source?: File;
  constructor(readonly name: string) {}
  async getFile(): Promise<File> {
    return this.source ?? new File([this.data.slice()], this.name);
  }
  async createWritable() {
    const parts: Uint8Array[] = [];
    return {
      write: async (data: BufferSource | string) => {
        parts.push(typeof data === "string" ? new TextEncoder().encode(data)
          : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data));
      },
      close: async () => {
        this.data = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
        let offset = 0;
        for (const part of parts) {
          this.data.set(part, offset);
          offset += part.length;
        }
      }
    };
  }
}

export class MemoryFolder implements FolderHandle {
  readonly kind = "directory";
  private readonly entries = new Map<string, MemoryFolder | MemoryFile>();
  constructor(readonly name: string) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MemoryFolder> {
    const entry = this.entry(name, options?.create, () => new MemoryFolder(name));
    if (!(entry instanceof MemoryFolder)) throw new DOMException(name + " n’est pas un dossier", "TypeMismatchError");
    return entry;
  }
  async getFileHandle(name: string, options?: { create?: boolean }): Promise<MemoryFile> {
    const entry = this.entry(name, options?.create, () => new MemoryFile(name));
    if (!(entry instanceof MemoryFile)) throw new DOMException(name + " n’est pas un fichier", "TypeMismatchError");
    return entry;
  }
  async removeEntry(name: string): Promise<void> {
    if (!this.entries.delete(name)) throw new DOMException(name + " introuvable", "NotFoundError");
  }
  async *values() {
    yield* this.entries.values();
  }
  async queryPermission(): Promise<"granted"> {
    return "granted";
  }
  async requestPermission(): Promise<"granted"> {
    return "granted";
  }

  private entry<T extends MemoryFolder | MemoryFile>(name: string, create: boolean | undefined, make: () => T) {
    let entry = this.entries.get(name);
    if (!entry) {
      if (!create) throw new DOMException(name + " introuvable", "NotFoundError");
      this.entries.set(name, entry = make());
    }
    return entry;
  }

  /** The folders picked with a directory input, files at their webkitRelativePath. */
  static fromFiles(files: File[]): MemoryFolder {
    const root = new MemoryFolder("sélection");
    return root.adopt(files);
  }

  private adopt(files: File[]): this {
    for (const file of files) {
      const parts = (file.webkitRelativePath || file.name).split("/").filter(Boolean);
      let folder: MemoryFolder = this;
      for (const part of parts.slice(0, -1)) folder = folder.entry(part, true, () => new MemoryFolder(part)) as MemoryFolder;
      const entry = folder.entry(parts[parts.length - 1]!, true, () => new MemoryFile(parts[parts.length - 1]!)) as MemoryFile;
      entry.source = file;
    }
    return this;
  }

  /** Reads a ZIP: stored entries as this extension writes them, or deflated ones (re-zipped by hand). */
  static async fromZip(bytes: Uint8Array, name: string): Promise<MemoryFolder> {
    const root = new MemoryFolder(name);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        end = i;
        break;
      }
    }
    if (end < 0) throw new Error("Ce fichier n’est pas un ZIP lisible.");
    const count = view.getUint16(end + 10, true);
    let offset = view.getUint32(end + 16, true);
    const decoder = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (view.getUint32(offset, true) !== 0x02014b50) throw new Error("Répertoire du ZIP endommagé.");
      const method = view.getUint16(offset + 10, true);
      const size = view.getUint32(offset + 20, true);
      const nameLength = view.getUint16(offset + 28, true);
      const skip = nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
      const local = view.getUint32(offset + 42, true);
      const path = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength)).replace(/\\/g, "/");
      offset += 46 + skip;
      const parts = path.split("/").filter(part => part && part !== "." && part !== "..");
      if (path.endsWith("/") || !parts.length) continue;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + size);
      if (method !== 0 && method !== 8) throw new Error("Compression non prise en charge : " + path);
      const data = method === 0 ? raw : new Uint8Array(await new Response(
        new Blob([raw.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"))
      ).arrayBuffer());
      let folder: MemoryFolder = root;
      for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true });
      (await folder.getFileHandle(parts[parts.length - 1]!, { create: true })).data = data;
    }
    return root;
  }
}
