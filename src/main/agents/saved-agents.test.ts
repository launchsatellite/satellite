import { chmod, mkdtemp, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MessageBoxOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { findProgram } from "../platform/saved-program.ts";
import { createSavedAgents } from "./saved-agents.ts";

vi.mock("../platform/saved-program.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../platform/saved-program.ts")>();
  return { ...actual, findProgram: vi.fn(actual.findProgram) };
});

const missing = "custom:6f1c2a7e-3b4d-4c5e-9f60-000000000001";
const page = { id: 1, emit: () => undefined, onGone: () => undefined };

describe("createSavedAgents", () => {
  let home: string;
  let program: string;
  let quoted: string;
  const confirm = vi.fn<(question: MessageBoxOptions) => Promise<boolean>>();

  const create = () => createSavedAgents({ home, confirm });
  const agent = (fields: object = {}) => ({
    id: null,
    name: "My agent",
    start: quoted,
    message: null,
    resume: null,
    ...fields,
  });

  const save = async (saved: ReturnType<typeof create>, fields: object = {}) =>
    saved.handlers["agents.save"](agent(fields), page);

  beforeEach(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), "satellite agents ")));
    program = join(home, process.platform === "win32" ? "agent.exe" : "agent");
    quoted = `"${program}"`;
    await writeFile(program, "");
    await chmod(program, 0o755);
    confirm.mockReset().mockResolvedValue(true);
  });

  it("saves what the question showed, and reads it back after a restart", async () => {
    const saved = create();
    const answer = await save(saved, {
      start: `${quoted} --say "two words" ""`,
      message: `${quoted} -- {message}`,
      resume: `${quoted} resume`,
    });
    expect(answer.saved).toBe(true);
    const [question] = confirm.mock.calls[0] ?? [];
    expect(question).toMatchObject({
      defaultId: 1,
      cancelId: 1,
      buttons: ["Save agent", "Cancel"],
    });
    expect(question?.detail).toContain(
      `Start\n${JSON.stringify(program)}\n"--say"  "two words"  ""`,
    );
    expect(question?.detail).toContain(
      `Start with a message\n${JSON.stringify(program)}\n"--"  "{message}"`,
    );
    expect(question?.detail).toContain(`Resume\n${JSON.stringify(program)}\n"resume"`);
    const [listed] = answer.agents;
    const again = create();
    expect(await again.get(listed?.id ?? missing)).toMatchObject({
      name: "My agent",
      start: [program, "--say", "two words", ""],
      message: [program, "--", "{message}"],
      resume: [program, "resume"],
    });
  });

  it("changes nothing when the question is canceled, for a new agent or a saved one", async () => {
    const saved = create();
    confirm.mockResolvedValue(false);
    expect(await save(saved)).toEqual({ saved: false, agents: [] });
    confirm.mockResolvedValue(true);
    const { agents } = await save(saved);
    const before = await readFile(join(home, "agents.json"), "utf8");
    confirm.mockResolvedValue(false);
    const changed = await save(saved, { id: agents[0]?.id, name: "Other", start: `${quoted} -x` });
    expect(changed).toEqual({ saved: false, agents });
    expect(await readFile(join(home, "agents.json"), "utf8")).toBe(before);
  });

  it("asks again for a new name alone, and marks hidden characters in a command", async () => {
    const saved = create();
    const { agents } = await save(saved);
    await save(saved, { id: agents[0]?.id, name: "Renamed", start: `${quoted} a‮b "c\\"` });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls[1]?.[0].message).toBe("Let Satellite run Renamed?");
    expect(confirm.mock.calls[1]?.[0].detail).toContain(String.raw`"a[U+202E]b"  "c\\"`);
  });

  it("writes look-alike, right-to-left and stacked characters and padding as codes", async () => {
    await save(create(), {
      name: "\u0421odex",
      start: `${quoted} "\u0441laude" "\u05d0" "e\u0301\u0301" "a  b" " c "`,
    });
    const [question] = confirm.mock.calls[0] ?? [];
    expect(question?.message).toBe("Let Satellite run [U+0421]odex?");
    expect(question?.detail).toContain(
      '"[U+0441]laude"  "[U+05D0]"  "e[U+0301][U+0301]"  "a[U+0020][U+0020]b"  "[U+0020]c[U+0020]"',
    );
  });

  it("takes as many arguments as a terminal starts with, and refuses one more", async () => {
    const saved = create();
    const start = `${quoted}${" a".repeat(100)}`;
    expect((await save(saved, { start })).saved).toBe(true);
    await expect(save(saved, { name: "More", start: `${start} a` })).rejects.toMatchObject({
      code: "refused",
    });
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it.skipIf(process.platform === "win32")(
    "refuses a program found in a folder whose name holds a newline, so the file still loads",
    async () => {
      const folder = await mkdtemp(join(home, "bin\n"));
      const file = join(folder, "satellite-odd-agent");
      await writeFile(file, "");
      await chmod(file, 0o755);
      vi.mocked(findProgram).mockResolvedValueOnce(file);
      await expect(save(create(), { start: "satellite-odd-agent" })).rejects.toMatchObject({
        code: "refused",
      });
      expect(confirm).not.toHaveBeenCalled();
    },
  );

  it("names a long refused word by its end, short enough for the bridge", async () => {
    const message = `${quoted} /${"a".repeat(600)}/bash {message}`;
    const refused: unknown = await save(create(), { message }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(BridgeFailure);
    const said = refused instanceof BridgeFailure ? refused.message : "";
    expect(said).toContain("a/bash there");
    expect(said.length).toBeLessThan(1000);
  });

  it("holds one question at a time, and no change gets in while it waits", async () => {
    const saved = create();
    const { agents } = await save(saved);
    const answered = Promise.withResolvers<boolean>();
    confirm.mockReturnValueOnce(answered.promise);
    const first = save(saved, { name: "First" });
    await vi.waitFor(() => {
      expect(confirm).toHaveBeenCalledTimes(2);
    });
    await expect(save(saved, { name: "Second" })).rejects.toMatchObject({ code: "refused" });
    await expect(
      saved.handlers["agents.remove"]({ id: agents[0]?.id ?? missing }, page),
    ).rejects.toMatchObject({ code: "refused" });
    answered.resolve(true);
    expect((await first).agents.map(({ name }) => name)).toEqual(["My agent", "First"]);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["an open quote", { start: 'agent "chat' }],
    ["no program", { start: " " }],
    ["an empty program", { start: '"" chat' }],
    ["a second line", { start: "agent\n--chat" }],
    ["a path inside the workspace", { start: "./agent" }],
    ["a path that climbs", { start: "../agent" }],
    ["a program that isn't there", { start: "satellite-no-such-agent" }],
    ["a name of Satellite's", { name: "claude CODE" }],
    ["a name that only looks like Satellite's", { name: "Ｃodex" }],
    ["a hidden character in the name", { name: "Cod​ex" }],
    ["a blank name", { name: "  " }],
  ])("refuses %s before it asks", async (_, fields) => {
    await expect(save(create(), fields)).rejects.toMatchObject({ code: "refused" });
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([
    ["message", ""],
    ["message", "--ask={message}"],
    ["message", "{message} {message}"],
    ["message", "{message} --ask={message}"],
    ["start", "{message}"],
    ["resume", "{message}"],
  ])("refuses the placeholder out of place, %s with %s", async (kind, rest) => {
    const fields = { [kind]: `${quoted} ${rest}` };
    await expect(save(create(), fields)).rejects.toMatchObject({ code: "refused" });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("refuses commands the question couldn't show in full", async () => {
    const hidden = "‮".repeat(250);
    await expect(save(create(), { start: `${quoted} ${hidden}` })).rejects.toMatchObject({
      code: "refused",
    });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("refuses a shell that would take the request as a command", async () => {
    const shell = join(home, process.platform === "win32" ? "cmd.exe" : "bash");
    await writeFile(shell, "");
    await chmod(shell, 0o755);
    const message = `"${shell}" -c {message}`;
    await expect(save(create(), { message })).rejects.toMatchObject({ code: "refused" });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("refuses a name another agent has, an agent that is gone and one too many", async () => {
    const saved = create();
    await save(saved);
    await expect(save(saved, { name: "MY AGENT" })).rejects.toMatchObject({ code: "refused" });
    await expect(save(saved, { id: missing, name: "Gone" })).rejects.toMatchObject({
      code: "not-found",
    });
    for (let index = 2; index <= 20; index += 1)
      await save(saved, { name: `Agent ${String(index)}` });
    await expect(save(saved, { name: "Agent 21" })).rejects.toMatchObject({ code: "limit" });
  });

  it.each([
    { start: ["agent"] },
    { name: "Mine\u202e" },
    { message: [process.execPath, "no request"] },
    { resume: [process.execPath, "{message}"] },
  ])("sets aside a file holding %j, which no save could have written", async (fields) => {
    const entry = {
      id: missing,
      name: "Planted",
      start: [program],
      message: null,
      resume: null,
      ...fields,
    };
    const text = JSON.stringify({ version: 1, agents: [entry] });
    await writeFile(join(home, "agents.json"), text);
    expect(await create().get(missing)).toBeUndefined();
    expect((await readdir(home)).some((name) => name.startsWith("agents.unreadable-"))).toBe(true);
  });

  it("leaves a newer file alone", async () => {
    const file = join(home, "agents.json");
    const newer = JSON.stringify({ version: 2, agents: [] });
    await writeFile(file, newer);
    await expect(save(create())).rejects.toMatchObject({ code: "refused" });
    expect(await readFile(file, "utf8")).toBe(newer);
  });
});
