import { existsSync, rmSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { appendStandInEvent } from "../stand-ins/stand-in-log.ts";
import { answerSandboxes } from "../stand-ins/vercel-sandboxes.ts";

const [build = "", home = "", guarded = ""] = process.argv.slice(2);
const bodyLimit = 5 * 1024 * 1024;
const login = "https://vercel.com/sso-api?url=verify";
const claims = { project_id: "prj_verify", owner_id: "team_verify0" };
const token = `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.c3RhbmQtaW4`;
const types: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".ttf": "font/ttf",
  ".webmanifest": "application/manifest+json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const { routes } = z
  .object({
    routes: z.array(
      z.union([
        z.strictObject({ handle: z.enum(["filesystem", "hit"]) }),
        z.strictObject({
          src: z.string(),
          headers: z.record(z.string(), z.string()),
          continue: z.literal(true),
        }),
      ]),
    ),
  })
  .parse(JSON.parse(await readFile(join(build, "config.json"), "utf8")));

const isMarked = (name: string): boolean => existsSync(join(home, name));

async function standInFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const address = new URL(input instanceof Request ? input.url : input);
  const method = init?.method ?? "GET";
  appendStandInEvent({
    ...{ type: "start", tool: "vercel", pid: process.pid },
    args: ["fetch", method, `${address.host}${address.pathname}`],
  });
  if (address.hostname === "127.0.0.1") {
    if (isMarked("login-unsure")) {
      rmSync(join(home, "login-unsure"));
      return new Response("down", { status: 502 });
    }
    return guarded === "true"
      ? new Response(null, { status: 302, headers: { location: login } })
      : new Response("open");
  }
  if (address.hostname !== "api.vercel.com") throw new Error(`no stand-in for ${address.host}`);
  if (isMarked("vercel-busy"))
    return Response.json({ error: { message: "slow" } }, { status: 429 });
  if (isMarked("vercel-down")) return new Response("down", { status: 500 });
  const body = typeof init?.body === "string" ? init.body : "";
  if (body.includes('"report"') && isMarked("report-fails")) {
    rmSync(join(home, "report-fails"));
    return new Response("down", { status: 502 });
  }
  const resume = address.searchParams.get("resume") === "true";
  const found = await answerSandboxes(
    join(home, "vercel"),
    method,
    address.pathname,
    () => body,
    resume,
  );
  const isMade = method === "POST" && /\/(?:fork|sandboxes)$/.test(address.pathname);
  if (found === undefined && isMade && isMarked("copy-lost")) {
    return new Response("lost", { status: 502 });
  }
  if (found === undefined) {
    return Response.json({ error: { message: "Not Found" } }, { status: 404 });
  }
  if (!Array.isArray(found)) return Response.json(found);
  return new Response(found.map((line) => JSON.stringify(line)).join("\n"));
}

function headersFor(path: string, phase: "filesystem" | "hit"): Record<string, string> {
  const headers: Record<string, string> = {};
  let current = "";
  for (const route of routes) {
    if ("handle" in route) current = route.handle;
    else if (
      (current === "" || (current === "hit" && phase === "hit")) &&
      new RegExp(route.src).test(path)
    )
      Object.assign(headers, route.headers);
  }
  return headers;
}

async function bodyOf(request: IncomingMessage): Promise<Buffer<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!(chunk instanceof Uint8Array)) throw new Error("a request came as text");
    size += chunk.byteLength;
    if (size > bodyLimit) throw new Error("a request was larger than Vercel takes");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function asked(request: IncomingMessage): Promise<Request> {
  const { host = "", origin } = request.headers;
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === "string") headers.set(name, value);
  }
  if (origin === `http://${host}`) headers.set("origin", `https://${host}`);
  headers.set("x-vercel-oidc-token", token);
  const method = request.method ?? "GET";
  const body = method === "GET" || method === "HEAD" ? null : await bodyOf(request);
  return new Request(`https://${host}/api`, { method, headers, body });
}

globalThis.fetch = standInFetch;
const { POST } = z
  .object({
    POST: z.custom<(request: Request) => Promise<Response>>((it) => typeof it === "function"),
  })
  .parse(await import(pathToFileURL(join(build, "functions", "api.func", "api.mjs")).href));

const files = new Map<string, Buffer>();
const root = join(build, "static");
for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath, entry.name);
  const path = file.slice(root.length).split(sep).join("/");
  files.set(path, await readFile(file));
}

async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  if (isMarked("login-ended") && !isMarked("login-back")) {
    response.writeHead(302, { location: login }).end();
    return;
  }
  if (path === "/api") {
    const said = await POST(await asked(request));
    const headers = new Headers(headersFor(path, "filesystem"));
    for (const [name, value] of said.headers) headers.set(name, value);
    if (isMarked("web-updated")) headers.set("x-satellite-version", "99.0.0");
    response.writeHead(said.status, Object.fromEntries(headers));
    response.end(Buffer.from(await said.arrayBuffer()));
    return;
  }
  if (path === "/") rmSync(join(home, "web-updated"), { force: true });
  const name = path === "/" ? "/index.html" : path;
  const file = files.get(name);
  if (file === undefined) {
    response.writeHead(404, headersFor(path, "filesystem")).end("Not found");
    return;
  }
  const type = types[extname(name)] ?? "application/octet-stream";
  response.writeHead(200, { ...headersFor(path, "hit"), "content-type": type }).end(file);
}

const server = createServer((request, response) => {
  answer(request, response).catch((error: unknown) => {
    console.error(error);
    if (!response.headersSent) response.writeHead(500);
    response.end();
  });
});
server.listen(0, "127.0.0.1", () => {
  const bound = server.address();
  if (bound !== null && typeof bound === "object") process.send?.(bound.port);
});
process.on("disconnect", () => {
  process.exit(0);
});
