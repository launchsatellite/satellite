import { mkdir, mkdtemp, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { defaultHue } from "../../shared/project-glyph.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { StoredProject } from "../projects/projects-file.ts";
import { createLooks } from "./project-looks.ts";

const page = { id: 1, emit: () => undefined, onGone: () => undefined };
const alphaId = "6f1c2a7e-3b4d-4c5e-9f60-000000000001";
const betaId = "6f1c2a7e-3b4d-4c5e-9f60-000000000002";
const tinyPng = Buffer.from("89504e470d0a1a0a0000000d49484452000000020000000100", "hex");

async function setUp() {
  const home = await realpath(await mkdtemp(join(tmpdir(), "satellite looks ")));
  const projects: StoredProject[] = [
    { id: alphaId, path: join(home, "code", "alpha"), workspaces: [] },
    { id: betaId, path: join(home, "code", "beta"), workspaces: [] },
  ];
  const answer = join(home, "chosen.png");
  const listed = { read: true };
  const create = () =>
    createLooks({
      home,
      store: {
        list: () => Promise.resolve(projects),
        project: (id) => {
          const found = projects.find((project) => project.id === id);
          return found === undefined
            ? Promise.reject(new BridgeFailure("not-found", "That project is not in Satellite."))
            : Promise.resolve(found);
        },
      },
      knownIds: () =>
        Promise.resolve(listed.read ? new Set(projects.map(({ id }) => id)) : undefined),
      chooseImage: () => Promise.resolve(answer),
      window: () => undefined,
      cut: () => Buffer.from("cut icon"),
    });
  return { home, projects, listed, answer, create };
}

function defaults() {
  return [
    { projectId: alphaId, hue: defaultHue("alpha"), seed: 0, image: null },
    { projectId: betaId, hue: defaultHue("beta"), seed: 0, image: null },
  ];
}

describe("project looks", () => {
  it("gives every project its face from its name when nothing was chosen", async () => {
    const { create } = await setUp();
    const { looks } = await create().handlers["looks.list"]({}, page);
    expect(looks).toEqual(defaults());
  });

  it("writes a queued save before flush answers, so a quit keeps it", async () => {
    const { home, create } = await setUp();
    const looks = create();
    const saving = looks.handlers["looks.save"]({ projectId: alphaId, hue: "rose", seed: 4 }, page);
    await looks.flush();
    const saved: unknown = JSON.parse(await readFile(join(home, "project-looks.json"), "utf8"));
    expect(saved).toEqual({ version: 1, looks: [{ projectId: alphaId, hue: "rose", seed: 4 }] });
    await saving;
  });

  it("keeps a chosen hue and seed across a restart and writes only changed looks", async () => {
    const { home, create } = await setUp();
    const first = create();
    const { look } = await first.handlers["looks.save"](
      { projectId: alphaId, hue: "rose", seed: 7 },
      page,
    );
    expect(look).toEqual({ projectId: alphaId, hue: "rose", seed: 7, image: null });
    await first.flush();
    const saved: unknown = JSON.parse(await readFile(join(home, "project-looks.json"), "utf8"));
    expect(saved).toEqual({ version: 1, looks: [{ projectId: alphaId, hue: "rose", seed: 7 }] });
    const { looks } = await create().handlers["looks.list"]({}, page);
    expect(looks[0]).toEqual(look);
  });

  it("drops the entry when a look is reset to the face its name gives", async () => {
    const { home, create } = await setUp();
    const looks = create();
    await looks.handlers["looks.save"]({ projectId: alphaId, hue: "rose", seed: 7 }, page);
    await looks.handlers["looks.save"](
      { projectId: alphaId, hue: defaultHue("alpha"), seed: 0 },
      page,
    );
    await looks.flush();
    const saved: unknown = JSON.parse(await readFile(join(home, "project-looks.json"), "utf8"));
    expect(saved).toEqual({ version: 1, looks: [] });
  });

  it("refuses a look for a project that is not in Satellite", async () => {
    const { create } = await setUp();
    const save = create().handlers["looks.save"](
      { projectId: "6f1c2a7e-3b4d-4c5e-9f60-000000000009", hue: "sky", seed: 0 },
      page,
    );
    await expect(save).rejects.toMatchObject({ code: "not-found" });
  });

  it("forgets a removed project's look and deletes its image", async () => {
    const { home, answer, create } = await setUp();
    await writeFile(answer, tinyPng);
    const looks = create();
    await looks.handlers["looks.save"]({ projectId: alphaId, hue: "rose", seed: 7 }, page);
    await looks.handlers["looks.save"]({ projectId: betaId, hue: "mint", seed: 2 }, page);
    const chosen = await looks.handlers["looks.choose-image"]({ projectId: alphaId }, page);
    expect(chosen.outcome).toBe("chosen");
    expect(await readdir(join(home, "project-icons"))).toEqual([`${alphaId}.png`]);
    await looks.forget(alphaId);
    await looks.flush();
    expect(await readdir(join(home, "project-icons"))).toEqual([]);
    const saved: unknown = JSON.parse(await readFile(join(home, "project-looks.json"), "utf8"));
    expect(saved).toEqual({ version: 1, looks: [{ projectId: betaId, hue: "mint", seed: 2 }] });
  });

  it("shows the image, and its glyph again once the image is cleared", async () => {
    const { answer, create } = await setUp();
    await writeFile(answer, tinyPng);
    const looks = create();
    await looks.handlers["looks.choose-image"]({ projectId: betaId }, page);
    const listed = await looks.handlers["looks.list"]({}, page);
    expect(listed.looks[1]?.image).toBe(Buffer.from("cut icon").toString("base64"));
    const { look } = await looks.handlers["looks.clear-image"]({ projectId: betaId }, page);
    expect(look.image).toBeNull();
  });

  it("refuses a text file named .png with its sentence and changes nothing", async () => {
    const { home, answer, create } = await setUp();
    await writeFile(answer, "not an image\n");
    const looks = create();
    const chosen = looks.handlers["looks.choose-image"]({ projectId: alphaId }, page);
    await expect(chosen).rejects.toMatchObject({
      code: "refused",
      message: "That file isn't a PNG or JPEG Satellite can read. Choose another image.",
    });
    await expect(readdir(join(home, "project-icons"))).rejects.toThrow();
  });

  it("drops the looks and images of projects no longer in Satellite, so the file stays bounded", async () => {
    const { home, create } = await setUp();
    const goneId = "6f1c2a7e-3b4d-4c5e-9f60-000000000009";
    await writeFile(
      join(home, "project-looks.json"),
      JSON.stringify({ version: 1, looks: [{ projectId: goneId, hue: "rose", seed: 3 }] }),
    );
    await mkdir(join(home, "project-icons"));
    await writeFile(join(home, "project-icons", `${goneId}.png`), tinyPng);
    await writeFile(join(home, "project-icons", "notes.txt"), "kept");
    const looks = create();
    await looks.handlers["looks.list"]({}, page);
    expect(await readdir(join(home, "project-icons"))).toEqual(["notes.txt"]);
    await looks.handlers["looks.save"]({ projectId: alphaId, hue: "teal", seed: 1 }, page);
    await looks.flush();
    const saved: unknown = JSON.parse(await readFile(join(home, "project-looks.json"), "utf8"));
    expect(saved).toEqual({ version: 1, looks: [{ projectId: alphaId, hue: "teal", seed: 1 }] });
  });

  it("keeps every image and look while the project list was missing or set aside", async () => {
    const { home, listed, create } = await setUp();
    listed.read = false;
    const other = { projectId: "6f1c2a7e-3b4d-4c5e-9f60-000000000009", hue: "rose", seed: 3 };
    await writeFile(
      join(home, "project-looks.json"),
      JSON.stringify({ version: 1, looks: [other] }),
    );
    await mkdir(join(home, "project-icons"));
    await writeFile(join(home, "project-icons", `${other.projectId}.png`), tinyPng);
    const looks = create();
    await looks.handlers["looks.list"]({}, page);
    expect(await readdir(join(home, "project-icons"))).toEqual([`${other.projectId}.png`]);
    await looks.handlers["looks.save"]({ projectId: alphaId, hue: "teal", seed: 1 }, page);
    const saved: unknown = JSON.parse(await readFile(join(home, "project-looks.json"), "utf8"));
    expect(saved).toEqual({
      version: 1,
      looks: [other, { projectId: alphaId, hue: "teal", seed: 1 }],
    });
  });

  it("sets a corrupt file aside and still gives every project its default face", async () => {
    const { home, create } = await setUp();
    await writeFile(join(home, "project-looks.json"), "{ cut off");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const looks = create();
    expect((await looks.handlers["looks.list"]({}, page)).looks).toEqual(defaults());
    const names = await readdir(home);
    expect(names.some((name) => name.startsWith("project-looks.unreadable-"))).toBe(true);
    await looks.handlers["looks.save"]({ projectId: alphaId, hue: "teal", seed: 1 }, page);
    error.mockRestore();
  });

  it("leaves a newer file byte for byte, shows default faces and refuses changes", async () => {
    const { home, create } = await setUp();
    const newer = JSON.stringify({ version: 2, looks: [{ projectId: alphaId, shape: "star" }] });
    await writeFile(join(home, "project-looks.json"), newer);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const looks = create();
    expect((await looks.handlers["looks.list"]({}, page)).looks).toEqual(defaults());
    const save = looks.handlers["looks.save"]({ projectId: alphaId, hue: "teal", seed: 1 }, page);
    await expect(save).rejects.toMatchObject({ code: "refused" });
    for (const channel of ["looks.choose-image", "looks.clear-image"] as const) {
      const change = looks.handlers[channel]({ projectId: alphaId }, page);
      await expect(change).rejects.toMatchObject({ code: "refused" });
    }
    await expect(readdir(join(home, "project-icons"))).rejects.toThrow();
    await looks.forget(alphaId);
    expect(await readFile(join(home, "project-looks.json"), "utf8")).toBe(newer);
    error.mockRestore();
  });
});
