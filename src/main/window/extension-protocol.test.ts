import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { serveExtension, viewPolicy, type ExtensionOrigins } from "./extension-protocol.ts";

let origins: ExtensionOrigins;

beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), "extension-protocol-"));
  const folder = join(root, "issues");
  const runtimeRoot = join(root, "runtime");
  await mkdir(join(folder, "dist"), { recursive: true });
  await mkdir(runtimeRoot);
  await writeFile(join(folder, "index.html"), "<p>issues</p>");
  await writeFile(join(folder, "dist", "app.js"), "export {};");
  await writeFile(join(folder, "data.bin"), "x");
  await writeFile(join(root, "secret.txt"), "secret");
  await writeFile(join(runtimeRoot, "view.js"), "runtime");
  await symlink(root, join(folder, "outside"), "junction");
  origins = {
    folderOf: (id) => Promise.resolve(id === "acme.issues" ? folder : undefined),
    runtimeRoot,
    developmentOrigin: undefined,
  };
});

function get(url: string, method = "GET"): Promise<Response> {
  return serveExtension(new Request(url, { method }), origins);
}

describe("serveExtension", () => {
  it("serves the extension's files with the view policy and its type", async () => {
    const response = await get("extension://acme.issues/dist/app.js");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("export {};");
    expect(response.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("null");
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toMatch(/frame-ancestors app:\/\/satellite$/);
    expect(policy).not.toContain("unsafe-eval");
    expect(response.headers.get("Connection-Allowlist")).toBe("(response-origin)");
  });

  it("lets the dev server embed views only in development", () => {
    expect(viewPolicy(undefined)).toMatch(/frame-ancestors app:\/\/satellite$/);
    expect(viewPolicy("http://localhost:5173")).toContain(
      "frame-ancestors app://satellite http://localhost:5173",
    );
  });

  it("serves the bare origin as index.html and an unknown type as bytes", async () => {
    expect(await (await get("extension://acme.issues/")).text()).toBe("<p>issues</p>");
    const bytes = await get("extension://acme.issues/data.bin");
    expect(bytes.headers.get("Content-Type")).toBe("application/octet-stream");
  });

  it("serves the runtime from the app's own files, only on an installed origin", async () => {
    expect(await (await get("extension://acme.issues/_satellite/view.js")).text()).toBe("runtime");
    expect((await get("extension://other.view/_satellite/view.js")).status).toBe(404);
  });

  it("refuses other methods, hosts and ports", async () => {
    expect((await get("extension://acme.issues/index.html", "POST")).status).toBe(404);
    expect((await get("extension://acme.other/index.html")).status).toBe(404);
    expect((await get("extension://acme.issues:8080/index.html")).status).toBe(404);
  });

  it("refuses every way out of the folder, a policy on the refusal too", async () => {
    for (const path of ["/%2e%2e/secret.txt", "/..%2fsecret.txt", "/outside/secret.txt", "/dist"]) {
      const response = await get(`extension://acme.issues${path}`);
      expect(response.status, path).toBe(404);
      expect(response.headers.get("Content-Security-Policy"), path).toContain("default-src 'none'");
    }
  });
});
