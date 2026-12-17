// Conversation Archivist — native messaging host.
//
// Gives every browser running the extension the same folder on disk: the central base.
// It only reads, writes, lists and removes files under that folder, and keeps index.json
// (conversation key → subfolder and version); the extension does the rest.
//
// Native messaging: each message is a 32-bit little-endian length followed by that many
// bytes of UTF-8 JSON, on stdin and stdout. Replies to the browser may not exceed 1 MB, so
// files are read in base64 chunks.
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const VERSION = 1;
const CHUNK = 600 * 1024; // 800 KB once in base64: under the 1 MB reply limit.

export function loadRoot() {
  const here = dirname(fileURLToPath(import.meta.url));
  return readFile(join(here, "config.json"), "utf8").then(text => JSON.parse(text.replace(/^\uFEFF/, "")).root);
}

/** A path inside the base, or an error: nothing outside the base can be reached. */
function inside(root, path = "") {
  if (typeof path !== "string" || path.includes("\0") || isAbsolute(path)) throw new Error("Chemin refusé");
  const target = resolve(root, path);
  const rest = relative(root, target);
  if (rest.startsWith("..") || isAbsolute(rest)) throw new Error("Chemin refusé");
  return target;
}

/**
 * Windows refuses to replace a file while another process has it open: another browser's
 * host reading it, or an antivirus scanning what was just written. That passes quickly.
 */
async function replace(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt >= 40) throw error;
      await new Promise(done => setTimeout(done, 50));
    }
  }
}

async function withIndexLock(root, change) {
  const lock = join(root, ".index.lock");
  for (let attempt = 0; ; attempt++) {
    try {
      const handle = await open(lock, "wx");
      await handle.close();
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      // A lock older than 30 s belongs to a host that died: take it over.
      const age = await stat(lock).then(info => Date.now() - info.mtimeMs, () => 0);
      if (age > 30_000 || attempt > 200) await rm(lock, { force: true });
      else await new Promise(done => setTimeout(done, 25));
    }
  }
  try {
    const index = await readIndex(root);
    change(index);
    const temporary = join(root, "index.json.part");
    await writeFile(temporary, JSON.stringify(index, null, 2));
    await replace(temporary, join(root, "index.json"));
    return index;
  } finally {
    await rm(lock, { force: true });
  }
}

async function readIndex(root) {
  try {
    const index = JSON.parse(await readFile(join(root, "index.json"), "utf8"));
    return index && typeof index === "object" && !Array.isArray(index) ? index : {};
  } catch {
    return {};
  }
}

export async function handle(root, request) {
  switch (request.op) {
    case "hello":
      await mkdir(root, { recursive: true });
      return { version: VERSION, root };
    case "index":
      return { index: await readIndex(root) };
    case "indexSet":
      if (typeof request.key !== "string" || !request.entry) throw new Error("Entrée invalide");
      return { index: await withIndexLock(root, index => { index[request.key] = request.entry; }) };
    case "indexRemove":
      return { index: await withIndexLock(root, index => { delete index[request.key]; }) };
    case "list": {
      const entries = await readdir(inside(root, request.path), { withFileTypes: true }).catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!entries) return { entries: null };
      return {
        entries: entries
          .filter(entry => !entry.name.endsWith(".part") && !entry.name.startsWith("."))
          .map(entry => ({ name: entry.name, kind: entry.isDirectory() ? "directory" : "file" }))
      };
    }
    case "read": {
      const path = inside(root, request.path);
      const offset = Number(request.offset) || 0;
      const file = await open(path, "r");
      try {
        const { size } = await file.stat();
        const buffer = Buffer.alloc(Math.max(0, Math.min(CHUNK, size - offset)));
        await file.read(buffer, 0, buffer.length, offset);
        return { data: buffer.toString("base64"), size, next: offset + buffer.length };
      } finally {
        await file.close();
      }
    }
    case "write": {
      // Parts accumulate in a .part file, renamed over the target by the last one.
      const path = inside(root, request.path);
      const temporary = path + ".part";
      await mkdir(dirname(path), { recursive: true });
      const data = Buffer.from(String(request.data ?? ""), "base64");
      if (request.append) await writeFile(temporary, data, { flag: "a" });
      else await writeFile(temporary, data);
      if (request.final) await replace(temporary, path);
      return {};
    }
    case "remove":
      if (!request.path) throw new Error("Chemin refusé");
      await rm(inside(root, request.path), { recursive: Boolean(request.recursive), force: true });
      return {};
    default:
      throw new Error("Opération inconnue : " + request.op);
  }
}

/** Splits stdin into native messages. */
export function messages(stream, onMessage) {
  let pending = Buffer.alloc(0);
  stream.on("data", chunk => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 4) {
      const length = pending.readUInt32LE(0);
      if (pending.length < 4 + length) break;
      const body = pending.subarray(4, 4 + length);
      pending = pending.subarray(4 + length);
      onMessage(JSON.parse(body.toString("utf8")));
    }
  });
}

export function frame(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

async function main() {
  const root = resolve(await loadRoot());
  // Requests run one after the other, so a file's parts are written in order.
  let queue = Promise.resolve();
  messages(process.stdin, request => {
    queue = queue.then(async () => {
      let reply;
      try {
        reply = { id: request.id, ...(await handle(root, request)) };
      } catch (error) {
        reply = { id: request.id, error: error instanceof Error ? error.message : String(error) };
      }
      process.stdout.write(frame(reply));
    });
  });
  process.stdin.on("end", () => queue.then(() => process.exit(0)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
