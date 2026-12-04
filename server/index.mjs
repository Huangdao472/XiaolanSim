import crypto from "node:crypto";
import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AuthError,
  ConflictError,
  createWorkshopStore,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from "./workshopStore.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

const MAX_UPLOAD_BYTES = 512 * 1024;
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

async function readAppVersion() {
  try {
    const raw = await fs.readFile(path.join(projectRoot, "package.json"), "utf8");
    const parsed = JSON.parse(raw);
    return typeof parsed.version === "string" ? parsed.version : "0.2.4";
  } catch {
    return "0.2.4";
  }
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

class PayloadTooLargeError extends Error {
  constructor() {
    super("上传内容过大，单张地图不能超过 512 KB");
  }
}

async function readJsonBody(req, maxBytes = MAX_UPLOAD_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError();
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError("请求体不是合法的 JSON");
  }
}

function createRateLimiter(maxRequests, windowMs) {
  const hits = new Map();
  return (ip) => {
    if (!maxRequests || maxRequests <= 0) return true;
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      hits.set(ip, recent);
      return false;
    }
    recent.push(now);
    hits.set(ip, recent);
    return true;
  };
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress ?? "unknown";
}

function getHeaderString(req, name) {
  const raw = req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0]?.trim() ?? "";
  return typeof raw === "string" ? raw.trim() : "";
}

function isValidAdminToken(provided, expected) {
  if (!expected || !provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function serveStaticFile(req, res, distDir, pathname, corsHeaders) {
  const distRoot = path.resolve(distDir);
  let relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  try {
    relativePath = decodeURIComponent(relativePath);
  } catch {
    sendJson(res, 400, { error: "无效的请求路径" }, corsHeaders);
    return;
  }

  const candidate = path.resolve(distRoot, relativePath);
  if (candidate !== distRoot && !candidate.startsWith(distRoot + path.sep)) {
    sendJson(res, 403, { error: "拒绝访问" }, corsHeaders);
    return;
  }

  let targetFile = candidate;
  let stat = await fs.stat(targetFile).catch(() => null);
  if (stat?.isDirectory()) {
    targetFile = path.join(targetFile, "index.html");
    stat = await fs.stat(targetFile).catch(() => null);
  }

  if (!stat?.isFile()) {
    const ext = path.extname(relativePath);
    if (ext) {
      sendJson(res, 404, { error: "资源不存在" }, corsHeaders);
      return;
    }
    targetFile = path.join(distRoot, "index.html");
    stat = await fs.stat(targetFile).catch(() => null);
    if (!stat?.isFile()) {
      sendJson(res, 404, { error: "前端静态资源尚未构建（缺少 dist/index.html）" }, corsHeaders);
      return;
    }
  }

  const ext = path.extname(targetFile).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const isImmutableAsset = targetFile.startsWith(path.join(distRoot, "assets") + path.sep);
  const cacheControl =
    ext === ".html"
      ? "no-cache"
      : isImmutableAsset
        ? "public, max-age=31536000, immutable"
        : "public, max-age=3600";

  const baseHeaders = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": cacheControl,
    ...corsHeaders,
  };

  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === "string" && rangeHeader.startsWith("bytes=") && stat.size > 0) {
    const [startRaw, endRaw] = rangeHeader.slice(6).split("-");
    const start = startRaw ? Number.parseInt(startRaw, 10) : 0;
    const end = endRaw ? Number.parseInt(endRaw, 10) : stat.size - 1;
    if (
      Number.isInteger(start) && Number.isInteger(end) &&
      start >= 0 && start <= end && end < stat.size
    ) {
      res.writeHead(206, {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Content-Length": end - start + 1,
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      createReadStream(targetFile, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    ...baseHeaders,
    "Content-Length": stat.size,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(targetFile).pipe(res);
}

export function createWorkshopRequestHandler({
  distDir = path.join(projectRoot, "dist"),
  dataDir = path.join(projectRoot, "data", "workshop-maps"),
  corsOrigin = "*",
  rateLimitMax = 15,
  rateLimitWindowMs = 10 * 60 * 1000,
  adminToken = process.env.XIAOLAN_ADMIN_TOKEN || "",
  maxTotalMaps = 500,
} = {}) {
  const store = createWorkshopStore(dataDir, { maxTotalMaps });
  const allowUpload = createRateLimiter(rateLimitMax, rateLimitWindowMs);

  return async (req, res) => {
    const corsHeaders = {
      "Access-Control-Allow-Origin": corsOrigin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Creator-Token, X-Admin-Token",
    };

    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const pathname = url.pathname;
      const ip = getClientIp(req);
      const creatorToken = getHeaderString(req, "x-creator-token");
      const providedAdminToken = getHeaderString(req, "x-admin-token");
      const isAdmin = isValidAdminToken(providedAdminToken, adminToken.trim());

      if (req.method === "OPTIONS") {
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }

      if (pathname === "/api/health" && req.method === "GET") {
        const [version, maps] = await Promise.all([readAppVersion(), store.listMaps()]);
        sendJson(res, 200, { ok: true, version, communityMaps: maps.length }, corsHeaders);
        return;
      }

      if (pathname === "/api/workshop/auth" && req.method === "POST") {
        const body = await readJsonBody(req, 16 * 1024);
        const result = await store.recoverCreator({
          author: body.author,
          passcode: body.passcode,
          ip,
        });
        sendJson(res, 200, result, corsHeaders);
        return;
      }

      if (pathname === "/api/workshop/maps" && req.method === "GET") {
        const maps = await store.listMaps();
        sendJson(res, 200, { maps }, corsHeaders);
        return;
      }

      if (pathname === "/api/workshop/maps" && req.method === "POST") {
        if (!allowUpload(ip)) {
          sendJson(res, 429, { error: "上传过于频繁，请稍后再试" }, corsHeaders);
          return;
        }
        const body = await readJsonBody(req);
        const created = await store.createMap(body, { sessionToken: creatorToken, ip });
        sendJson(res, 201, created, corsHeaders);
        return;
      }

      const adminResetMatch = /^\/api\/workshop\/admin\/creators\/([^/]+)$/.exec(pathname);
      if (adminResetMatch && req.method === "DELETE") {
        if (!isAdmin) {
          sendJson(res, 403, { error: "需要有效的管理员口令" }, corsHeaders);
          return;
        }
        const author = decodeURIComponent(adminResetMatch[1]);
        const result = await store.resetCreator(author);
        sendJson(res, 200, result, corsHeaders);
        return;
      }

      const downloadMatch = /^\/api\/workshop\/maps\/([^/]+)\/download$/.exec(pathname);
      if (downloadMatch && req.method === "POST") {
        const id = decodeURIComponent(downloadMatch[1]);
        const updated = await store.incrementDownload(id);
        if (!updated) {
          sendJson(res, 404, { error: "未找到该社区地图" }, corsHeaders);
          return;
        }
        sendJson(res, 200, { id: updated.id, downloads: updated.downloads }, corsHeaders);
        return;
      }

      const itemMatch = /^\/api\/workshop\/maps\/([^/]+)$/.exec(pathname);
      if (itemMatch) {
        const id = decodeURIComponent(itemMatch[1]);
        if (req.method === "GET") {
          const map = await store.getMap(id);
          if (!map) {
            sendJson(res, 404, { error: "未找到该社区地图" }, corsHeaders);
            return;
          }
          sendJson(res, 200, { map }, corsHeaders);
          return;
        }
        if (req.method === "PUT") {
          if (!allowUpload(ip)) {
            sendJson(res, 429, { error: "操作过于频繁，请稍后再试" }, corsHeaders);
            return;
          }
          const body = await readJsonBody(req);
          const updated = await store.updateMap(id, body, { sessionToken: creatorToken, ip });
          sendJson(res, 200, updated, corsHeaders);
          return;
        }
        if (req.method === "DELETE") {
          const body = await readJsonBody(req, 16 * 1024);
          const result = await store.deleteMap(id, {
            sessionToken: creatorToken,
            author: body?.author,
            passcode: body?.passcode,
            isAdmin,
            ip,
          });
          sendJson(res, 200, result, corsHeaders);
          return;
        }
      }

      if (pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: "接口不存在" }, corsHeaders);
        return;
      }

      if (req.method !== "GET" && req.method !== "HEAD") {
        sendJson(res, 405, { error: "不支持的请求方法" }, corsHeaders);
        return;
      }

      await serveStaticFile(req, res, distDir, pathname, corsHeaders);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        sendJson(res, 413, { error: error.message }, corsHeaders);
        return;
      }
      if (error instanceof ValidationError) {
        sendJson(res, 400, { error: error.message }, corsHeaders);
        return;
      }
      if (error instanceof AuthError) {
        sendJson(res, 401, { error: error.message }, corsHeaders);
        return;
      }
      if (error instanceof ForbiddenError) {
        sendJson(res, 403, { error: error.message }, corsHeaders);
        return;
      }
      if (error instanceof NotFoundError) {
        sendJson(res, 404, { error: error.message }, corsHeaders);
        return;
      }
      if (error instanceof ConflictError) {
        sendJson(res, 409, { error: error.message }, corsHeaders);
        return;
      }
      if (error instanceof RateLimitError) {
        sendJson(res, 429, { error: error.message }, corsHeaders);
        return;
      }
      console.error("[workshop-server] request failed:", error);
      sendJson(res, 500, { error: "服务器内部错误" }, corsHeaders);
    }
  };
}

export function createWorkshopServer(options = {}) {
  return http.createServer(createWorkshopRequestHandler(options));
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  let cliPort;
  const portFlagIndex = process.argv.indexOf("--port");
  if (portFlagIndex >= 0 && process.argv[portFlagIndex + 1]) {
    cliPort = Number.parseInt(process.argv[portFlagIndex + 1], 10);
  }
  const host = process.env.HOST || "0.0.0.0";
  const envPort = process.env.PORT ? Number.parseInt(process.env.PORT, 10) : NaN;
  const port = Number.isInteger(envPort) && envPort > 0
    ? envPort
    : Number.isInteger(cliPort) && cliPort > 0
      ? cliPort
      : 8787;
  const distDir = process.env.XIAOLAN_DIST_DIR || path.join(projectRoot, "dist");
  const dataDir = process.env.XIAOLAN_DATA_DIR || path.join(projectRoot, "data", "workshop-maps");
  const server = createWorkshopServer({ distDir, dataDir });
  server.listen(port, host, () => {
    console.log(`[xiaolan-server] listening on http://${host}:${port}`);
    console.log(`[xiaolan-server] static dist: ${distDir}`);
    console.log(`[xiaolan-server] workshop data: ${dataDir}`);
  });
}
