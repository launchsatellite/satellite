import { describe, expect, it } from "vitest";
import { isPagePath, readManifest, runsOn } from "./manifest.ts";

const good = {
  apiVersion: 1,
  id: "acme.issues",
  name: "Issues",
  version: "1.2.0-beta.1",
  description: "Your issues beside your agents.",
  views: [{ id: "list", title: "Issues", in: "rail", page: "dist/index.html" }],
};

function problem(json: unknown): string | undefined {
  const read = readManifest(json);
  return read.ok ? undefined : read.problem;
}

describe("readManifest", () => {
  it("accepts a good manifest with platforms and a helper per system", () => {
    const read = readManifest({
      ...good,
      platforms: ["darwin", "linux"],
      helper: { darwin: { command: "node", args: ["helper.js"] } },
    });
    expect(read.ok).toBe(true);
  });

  it("refuses a field it doesn't know, at any depth, and names it", () => {
    expect(problem({ ...good, permissions: ["network"] })).toContain("permissions");
    expect(problem({ ...good, views: [{ ...good.views[0], preload: "x.js" }] })).toContain(
      "views.0.preload",
    );
  });

  it("asks for a newer Satellite for a newer apiVersion", () => {
    expect(problem({ ...good, apiVersion: 2 })).toBe("This extension needs a newer Satellite.");
  });

  it("refuses ids that are not lowercase dotted names or that a host would read as a number", () => {
    for (const id of ["acme", "Acme.issues", "acme..issues", "1.2", "acme.-x", "a".repeat(65)]) {
      expect(problem({ ...good, id }), id).toBeDefined();
    }
  });

  it("refuses names and titles with hidden characters or over their length", () => {
    expect(problem({ ...good, name: "Iss\u202eues" })).toBeDefined();
    expect(problem({ ...good, name: "x".repeat(25) })).toBeDefined();
    expect(problem({ ...good, version: "1.0" })).toBeDefined();
  });

  it("refuses repeated view ids, no views and a helper with no system", () => {
    expect(problem({ ...good, views: [] })).toBeDefined();
    expect(problem({ ...good, views: [good.views[0], good.views[0]] })).toBeDefined();
    expect(problem({ ...good, helper: {} })).toBeDefined();
    expect(problem({ ...good, helper: { command: "node", args: ["a\nb"] } })).toBeDefined();
  });

  it("takes an icon only as a png path inside the folder", () => {
    expect(readManifest({ ...good, icon: "icon.png" }).ok).toBe(true);
    for (const icon of ["icon.svg", "../icon.png", "/icon.png", "_satellite/icon.png", ""]) {
      expect(problem({ ...good, icon }), icon).toContain("icon");
    }
  });

  it("never echoes a hostile key into the sentence", () => {
    expect(problem({ ...good, "\u202eevil": 1 })).not.toContain("evil");
  });
});

describe("isPagePath", () => {
  it("takes plain relative html paths only", () => {
    expect(isPagePath("index.html")).toBe(true);
    expect(isPagePath("dist/view-1.html")).toBe(true);
    for (const page of [
      "../index.html",
      "/index.html",
      "dist/../../x.html",
      "./index.html",
      "dist\\index.html",
      "C:/x.html",
      "index.js",
      "dist//index.html",
      "_satellite/view.html",
      "index.html?x",
      ".hidden/index.html",
    ]) {
      expect(isPagePath(page), page).toBe(false);
    }
  });
});

describe("runsOn", () => {
  it("runs everywhere without platforms and only on listed ones with them", () => {
    const read = readManifest({ ...good, platforms: ["linux"] });
    if (!read.ok) throw new Error(read.problem);
    expect(runsOn(read.manifest, "linux")).toBe(true);
    expect(runsOn(read.manifest, "darwin")).toBe(false);
  });
});
