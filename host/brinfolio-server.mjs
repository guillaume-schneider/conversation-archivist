// Brinfolio — standalone local web app server (127.0.0.1).
//
// Serves the built library UI (dist/) as a local web app / PWA, exposes the central base
// over authenticated HTTP (/api/host), accepts companion/plugin ingestion (/api/ingest),
// and broadcasts live updates via Server-Sent Events (/api/events) when files change on disk.
//
//   node host/brinfolio-server.mjs [--port 4317] [--root <dossier>] [--no-open]
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { watch } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, FOLDER_NAME, handle, loadRoot, VERSION } from "./archivist-host.mjs";

export const DEFAULT_PORT = 4317;
const MAX_BODY = 32 * 1024 * 1024;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2d6a4f"/><path d="M18 18h28v6H18zm0 12h28v6H18zm0 12h18v6H18z" fill="#f7f9f7"/></svg>`;

function isAllowedOrigin(origin) {
  return typeof origin === "string" && (/^chrome-extension:\/\/[a-p]{32}$/.test(origin) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin));
}

function setCors(req, res) {
  const origin = req.headers.origin;
  if (isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Vary", "Origin");
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("Requête trop volumineuse");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function safeInside(baseDir, relPath) {
  const clean = String(relPath ?? "").replace(/^\/+/, "");
  if (!clean || clean.includes("\0") || isAbsolute(clean)) return undefined;
  const target = resolve(baseDir, clean);
  const rest = relative(baseDir, target);
  if (rest.startsWith("..") || isAbsolute(rest)) return undefined;
  return target;
}

function safeFolderSlug(key) {
  return String(key).replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "archive";
}

/** Creates and starts a local Brinfolio HTTP server bound strictly to 127.0.0.1. */
export async function createLocalServer({
  port = DEFAULT_PORT,
  root,
  dist = resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist"),
  config = CONFIG,
  token = randomBytes(24).toString("hex"),
  watchDisk = true
} = {}) {
  let currentRoot = resolve(root ?? await loadRoot(config).catch(() => join(homedir(), "Documents", FOLDER_NAME)));
  await mkdir(currentRoot, { recursive: true });

  const clients = new Set();
  let notifyTimer;
  let lastOwnHostWriteAt = 0;
  const broadcastChanged = () => {
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      for (const client of clients) {
        try {
          client.write("event: changed\ndata: {}\n\n");
        } catch {
          clients.delete(client);
        }
      }
    }, 300);
  };

  let watcher;
  const startWatcher = () => {
    try { watcher?.close(); } catch {}
    if (!watchDisk) return;
    try {
      watcher = watch(currentRoot, { persistent: false }, (_event, filename) => {
        if (!filename || String(filename).endsWith(".part") || String(filename).endsWith(".lock")) return;
        // Ignore filesystem events caused by the local web app's own /api/host sync writes.
        if (Date.now() - lastOwnHostWriteAt < 2500) return;
        broadcastChanged();
      });
    } catch {
      // Optional best-effort watcher.
    }
  };
  startWatcher();

  const checkToken = req => {
    const auth = req.headers.authorization;
    if (auth === `Bearer ${token}`) return true;
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    return url.searchParams.get("token") === token;
  };

  const server = createServer(async (req, res) => {
    setCors(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;

    try {
      if (req.method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, { ok: true, name: "brinfolio", version: VERSION, root: currentRoot });
        return;
      }

      if (req.method === "GET" && pathname === "/api/events") {
        if (!checkToken(req)) {
          sendJson(res, 401, { error: "Jeton invalide" });
          return;
        }
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive"
        });
        res.write(": connected\n\n");
        clients.add(res);
        const keepAlive = setInterval(() => {
          try { res.write(": ping\n\n"); } catch { clients.delete(res); }
        }, 25_000);
        req.on("close", () => {
          clearInterval(keepAlive);
          clients.delete(res);
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/host") {
        if (!checkToken(req)) {
          sendJson(res, 401, { error: "Jeton invalide" });
          return;
        }
        const request = await readBody(req);
        if (["write", "indexSet", "indexRemove", "remove", "setRoot"].includes(request?.op)) {
          lastOwnHostWriteAt = Date.now();
        }
        const reply = await handle(currentRoot, request, config);
        if (request?.op === "setRoot" && typeof reply?.root === "string") {
          currentRoot = reply.root;
          startWatcher();
        }
        if (["write", "indexSet", "indexRemove", "remove", "setRoot"].includes(request?.op)) {
          lastOwnHostWriteAt = Date.now();
        }
        sendJson(res, 200, reply ?? {});
        return;
      }

      if (req.method === "POST" && pathname === "/api/ingest") {
        const fromExtension = /^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin ?? "");
        if (!checkToken(req) && !fromExtension) {
          sendJson(res, 401, { error: "Jeton ou origine compagnon requis" });
          return;
        }
        const payload = await readBody(req);
        const archive = payload?.archive ?? payload;
        if (!archive || typeof archive.key !== "string" || !Array.isArray(archive.messages)) {
          sendJson(res, 400, { error: "Archive invalide : key et messages sont requis." });
          return;
        }
        const { index } = await handle(currentRoot, { op: "index" }, config);
        const existingFolder = index?.[archive.key]?.folder;
        const folder = existingFolder || safeFolderSlug(archive.key);
        const updatedAt = typeof archive.updatedAt === "string" ? archive.updatedAt : new Date().toISOString();
        const data = Buffer.from(JSON.stringify({ ...archive, updatedAt }, null, 2), "utf8").toString("base64");
        await handle(currentRoot, { op: "write", path: `${folder}/conversation.json`, data, append: false, final: true }, config);
        await handle(currentRoot, {
          op: "indexSet",
          key: archive.key,
          entry: {
            folder,
            updatedAt,
            title: archive.conversation?.title ?? "Conversation",
            provider: archive.provider ?? "brinfolio"
          }
        }, config);
        broadcastChanged();
        sendJson(res, 200, { ok: true, key: archive.key, folder, updatedAt });
        return;
      }

      if (req.method === "GET" && pathname === "/manifest.webmanifest") {
        res.writeHead(200, { "Content-Type": MIME[".webmanifest"], "Cache-Control": "no-cache" });
        res.end(JSON.stringify({
          name: "Brinfolio",
          short_name: "Brinfolio",
          start_url: "/",
          display: "standalone",
          background_color: "#f7f9f7",
          theme_color: "#2d6a4f",
          icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }]
        }, null, 2));
        return;
      }

      if (req.method === "GET" && pathname === "/icon.svg") {
        res.writeHead(200, { "Content-Type": MIME[".svg"], "Cache-Control": "public, max-age=86400" });
        res.end(ICON_SVG);
        return;
      }

      if (req.method === "GET" && (pathname === "/" || pathname === "/index.html" || pathname === "/src/views/library/library.html")) {
        const htmlPath = join(dist, "src", "views", "library", "library.html");
        const exists = await stat(htmlPath).then(info => info.isFile(), () => false);
        if (!exists) {
          res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Interface non compilée (dist/ absent). Lancez d’abord : npm run build");
          return;
        }
        const raw = await readFile(htmlPath, "utf8");
        const normalized = raw
          .replace(/(src|href)="\.\.\/\.\.\/\.\.\/assets\//g, '$1="/assets/')
          .replace(
            "</head>",
            `<link rel="manifest" href="/manifest.webmanifest" />\n<script>window.__BRINFOLIO_APP__=${JSON.stringify({ token, root: currentRoot })};</script>\n</head>`
          );
        res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-store" });
        res.end(normalized);
        return;
      }

      if (req.method === "GET") {
        const filePath = safeInside(dist, pathname);
        if (filePath && await stat(filePath).then(info => info.isFile(), () => false)) {
          const type = MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
          res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
          res.end(await readFile(filePath));
          return;
        }
      }

      sendJson(res, 404, { error: "Ressource introuvable" });
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(port, "127.0.0.1", () => resolveListen());
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const appUrl = `http://127.0.0.1:${actualPort}`;

  return {
    server,
    port: actualPort,
    url: appUrl,
    token,
    get root() { return currentRoot; },
    async close() {
      clearTimeout(notifyTimer);
      try { watcher?.close(); } catch {}
      for (const client of clients) {
        try { client.end(); } catch {}
      }
      clients.clear();
      await new Promise(done => server.close(() => done()));
    }
  };
}

function openBrowser(url) {
  if (process.platform === "win32") {
    execFile("cmd.exe", ["/c", "start", "", url], { windowsHide: true }, () => {});
  } else if (process.platform === "darwin") {
    execFile("open", [url], () => {});
  } else {
    execFile("xdg-open", [url], () => {});
  }
}

async function main() {
  const args = process.argv.slice(2);
  const argValue = flag => {
    const idx = args.indexOf(flag);
    return idx !== -1 ? args[idx + 1] : undefined;
  };
  const port = Number(argValue("--port") ?? process.env.BRINFOLIO_PORT ?? DEFAULT_PORT);
  const root = argValue("--root");
  const noOpen = args.includes("--no-open");

  const running = await createLocalServer({ port, root });
  console.log(`Brinfolio (app locale) démarré sur ${running.url}`);
  console.log(`  Base sur disque : ${running.root}`);
  console.log(`  Mode compagnon  : l’extension Chrome synchronise automatiquement avec cette base.`);
  console.log(`  Appuyez sur Ctrl+C pour arrêter.`);
  if (!noOpen) openBrowser(running.url);

  const shutdown = () => void running.close().then(() => process.exit(0));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
