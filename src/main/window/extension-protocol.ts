import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { extname } from "node:path";
import { Readable } from "node:stream";
import { runtimeFolder } from "../../shared/extensions/manifest.ts";
import { nonBlocking, noFollow } from "../platform/file-system.ts";
import { resolveInside } from "../platform/paths.ts";

export interface ExtensionOrigins {
  folderOf(id: string): Promise<string | undefined>;
  runtimeRoot: string;
  developmentOrigin: string | undefined;
}

const windowOrigin = "app://satellite";
const servedBytes = 20 * 1024 * 1024;
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
};

export function viewPolicy(developmentOrigin: string | undefined): string {
  const ancestors =
    developmentOrigin === undefined ? [windowOrigin] : [windowOrigin, developmentOrigin];
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${ancestors.join(" ")}`,
  ].join("; ");
}

function headers(developmentOrigin: string | undefined, type?: string): Headers {
  const result = new Headers({
    "Content-Security-Policy": viewPolicy(developmentOrigin),
    "Connection-Allowlist": "(response-origin)",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "null",
  });
  if (type !== undefined) result.set("Content-Type", type);
  return result;
}

function decodedPath(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname === "/" ? "/index.html" : pathname);
  } catch {
    return undefined;
  }
}

async function openServed(file: string): Promise<ReadableStream | undefined> {
  const handle = await open(file, constants.O_RDONLY | noFollow | nonBlocking).catch(
    () => undefined,
  );
  if (handle === undefined) return undefined;
  const info = await handle.stat().catch(() => undefined);
  if (info?.isFile() !== true || info.size > servedBytes) {
    await handle.close();
    return undefined;
  }
  return Readable.toWeb(handle.createReadStream({ end: servedBytes - 1 }));
}

async function servedFile(url: URL, origins: ExtensionOrigins): Promise<string | undefined> {
  const path = decodedPath(url.pathname);
  if (path === undefined || path.includes("\0")) return undefined;
  const folder = await origins.folderOf(url.hostname);
  if (folder === undefined) return undefined;
  const runtime = `/${runtimeFolder}/`;
  return path.startsWith(runtime)
    ? resolveInside(origins.runtimeRoot, path.slice(runtime.length))
    : resolveInside(folder, path);
}

export async function serveExtension(
  request: Request,
  origins: ExtensionOrigins,
): Promise<Response> {
  const url = new URL(request.url);
  const file =
    request.method === "GET" && url.protocol === "extension:" && url.host === url.hostname
      ? await servedFile(url, origins)
      : undefined;
  const body = file === undefined ? undefined : await openServed(file);
  if (file === undefined || body === undefined) {
    return new Response("Not found", { status: 404, headers: headers(origins.developmentOrigin) });
  }
  const type = contentTypes[extname(file).toLowerCase()] ?? "application/octet-stream";
  return new Response(body, { status: 200, headers: headers(origins.developmentOrigin, type) });
}
