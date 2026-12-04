import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exitOfTool, runTool, type ToolRun } from "../platform/tools.ts";
import { emptyOverlay, type Overlay } from "./profile-environment.ts";
import {
  createStatusReader,
  parseClaudeStatus,
  parseCodexLogin,
  readCodexAccount,
} from "./profile-status.ts";

vi.mock(import("../platform/tools.ts"), async (original) => ({
  ...(await original()),
  runTool: vi.fn(),
  exitOfTool: vi.fn(() => Promise.resolve(0)),
}));

const folder = "/home/<name>/.claude";
const folders = () =>
  Promise.resolve({
    claude: folder,
    codex: "/home/<name>/.codex",
    gh: "/home/<name>/.config/gh",
    claudeJson: "/home/<name>/.claude.json",
    claudeGiven: folder,
  });

function ran(exitCode: number, stdout: string, stderr = ""): ToolRun {
  return { exitCode, stdout, stderr };
}

async function standIn(script: string): Promise<void> {
  const file = join(await mkdtemp(join(tmpdir(), "satellite-app-server-")), "codex.mjs");
  await writeFile(file, script);
  vi.stubEnv("SATELLITE_CODEX", JSON.stringify([process.execPath, file]));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(runTool).mockReset();
});

describe("parseClaudeStatus", () => {
  it("claude signed in with email and organisation", () => {
    const run = ran(
      0,
      JSON.stringify({
        loggedIn: true,
        authMethod: "claude.ai",
        email: "someone@example.com",
        orgName: "Example Labs",
        subscriptionType: "max",
        configDirectory: "/home/<name>/work/claude",
        extra: { ignored: true },
      }),
    );
    expect(parseClaudeStatus(run, folder)).toEqual({
      state: "signed-in",
      account: "someone@example.com",
      detail: "Example Labs",
      folder: "/home/<name>/work/claude",
    });
  });

  it("claude signed in with an API key and no email", () => {
    const run = ran(0, JSON.stringify({ loggedIn: true, authMethod: "api_key" }));
    expect(parseClaudeStatus(run, folder)).toEqual({
      state: "signed-in",
      account: null,
      detail: "API key",
      folder,
    });
  });

  it("claude exit 1 is signed out", () => {
    expect(parseClaudeStatus(ran(1, "{}"), folder)).toEqual({ state: "signed-out", folder });
    const out = ran(0, JSON.stringify({ loggedIn: false, authMethod: "none" }));
    expect(parseClaudeStatus(out, folder)).toEqual({ state: "signed-out", folder });
  });

  it("claude garbage is unknown", () => {
    expect(parseClaudeStatus(ran(0, "Logged in, probably"), folder)).toEqual({
      state: "unknown",
      folder,
    });
    expect(parseClaudeStatus(ran(0, JSON.stringify({ authMethod: 7 })), folder)).toEqual({
      state: "unknown",
      folder,
    });
  });

  it("claude output over the limit is unknown", () => {
    const run = ran(
      0,
      JSON.stringify({ loggedIn: true, authMethod: "claude.ai", padding: "x".repeat(70_000) }),
    );
    expect(parseClaudeStatus(run, folder)).toEqual({ state: "unknown", folder });
  });
});

describe("parseCodexLogin", () => {
  it("codex exit 0 is signed in and exit 1 signed out", () => {
    expect(parseCodexLogin(ran(0, "", "Logged in using ChatGPT"))).toBe("signed-in");
    expect(parseCodexLogin(ran(1, "", "Not logged in"))).toBe("signed-out");
    expect(parseCodexLogin(ran(2, "", "Logged in using ChatGPT"))).toBe("unknown");
  });
});

describe("createStatusReader", () => {
  it("two reads of one folder at once run the tool once", async () => {
    const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
    vi.mocked(runTool).mockImplementation(async (tool, args) => {
      if (tool === "claude") {
        await held;
        return ran(0, JSON.stringify({ loggedIn: true, authMethod: "api_key" }));
      }
      if (tool === "gh" && args[0] === "--version") return ran(0, "gh version 2.80.0\n");
      return ran(1, "");
    });
    const reader = createStatusReader({ folders, version: "0" });
    const both = Promise.all([reader.read(null, emptyOverlay), reader.read(null, emptyOverlay)]);
    release(undefined);
    const [first, second] = await both;
    expect(first.claude).toEqual(second.claude);
    expect(first.claude).toMatchObject({ state: "signed-in", detail: "API key" });
    const claudeRuns = vi.mocked(runTool).mock.calls.filter(([tool]) => tool === "claude");
    expect(claudeRuns).toHaveLength(1);
  });

  it("a fresh read waits for the one running, then asks once for every fresh read meanwhile", async () => {
    const holds = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
    const answers = [
      { loggedIn: false, authMethod: "none" },
      { loggedIn: true, authMethod: "claude.ai", email: "work@example.com" },
    ];
    let running = 0;
    let most = 0;
    vi.mocked(runTool).mockImplementation(async (tool, args) => {
      if (tool === "claude") {
        running += 1;
        most = Math.max(most, running);
        const answer = answers.shift();
        await holds.shift()?.promise;
        running -= 1;
        return ran(answer?.loggedIn === true ? 0 : 1, JSON.stringify(answer));
      }
      if (tool === "gh" && args[0] === "--version") return ran(0, "gh version 2.80.0\n");
      return ran(1, "");
    });
    const [first, second] = holds;
    const reader = createStatusReader({ folders, version: "0", show: (path) => path });
    const claudeRuns = () => vi.mocked(runTool).mock.calls.filter(([tool]) => tool === "claude");
    const before = reader.read(null, emptyOverlay);
    await vi.waitFor(() => {
      expect(claudeRuns()).toHaveLength(1);
    });
    const after = reader.read(null, emptyOverlay, true);
    const again = reader.read(null, emptyOverlay, true);
    const joining = reader.read(null, emptyOverlay);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(claudeRuns()).toHaveLength(1);
    first?.resolve(undefined);
    expect((await before).claude).toMatchObject({ state: "signed-out" });
    await vi.waitFor(() => {
      expect(claudeRuns()).toHaveLength(2);
    });
    second?.resolve(undefined);
    expect((await after).claude).toMatchObject({ state: "signed-in", account: "work@example.com" });
    expect((await again).claude).toEqual((await after).claude);
    expect((await joining).claude).toEqual((await after).claude);
    expect(claudeRuns()).toHaveLength(2);
    expect(most).toBe(1);
  });

  it("a folder carries its shown form beside the exact one", async () => {
    vi.mocked(runTool).mockImplementation((tool, args) => {
      if (tool === "claude") return Promise.resolve(ran(1, JSON.stringify({ loggedIn: false })));
      if (tool === "gh" && args[0] === "--version") {
        return Promise.resolve(ran(0, "gh version 2.80.0\n"));
      }
      return Promise.resolve(ran(1, ""));
    });
    const show = (path: string) => path.replace("/home/<name>", "~");
    const answer = await createStatusReader({ folders, version: "0", show }).read(
      null,
      emptyOverlay,
    );
    expect(answer.claude).toEqual({ state: "signed-out", folder, shown: "~/.claude" });
  });

  it("an own GitHub on gh older than 2.75 answers needs-update and never asks who is signed in", async () => {
    const own = await mkdtemp(join(tmpdir(), "satellite-gh-"));
    await writeFile(join(own, "hosts.yml"), "github.com:\n    user: octo-work\n");
    const overlay: Overlay = { set: { GH_CONFIG_DIR: own }, remove: [], gitConfig: [] };
    const answerWith = async (version: string) => {
      vi.mocked(runTool).mockReset();
      vi.mocked(runTool).mockImplementation((tool, args) =>
        Promise.resolve(
          tool === "gh" && args[0] === "--version"
            ? ran(0, `gh version ${version}\n`)
            : ran(0, "github.com\n  ✓ Logged in to github.com account octo-work (keyring)\n"),
        ),
      );
      const reader = createStatusReader({ folders, version: "0", show: (path) => path });
      return {
        work: (
          await reader.read("6f1c2a7e-3b4d-4c5e-9f60-000000000001", overlay, false, "octo-work")
        ).gh,
        yours: (await reader.read(null, emptyOverlay)).gh,
      };
    };
    const old = await answerWith("2.74.2");
    expect(old.work).toEqual({ state: "needs-update", folder: own, shown: own });
    const ghAsks = vi.mocked(runTool).mock.calls.filter(([tool]) => tool === "gh");
    expect(ghAsks.filter(([, args]) => args[0] === "auth")).toHaveLength(1);
    expect(old.yours).toMatchObject({ state: "signed-in", account: "octo-work" });
    expect((await answerWith("2.75.0")).work).toMatchObject({
      state: "signed-in",
      account: "octo-work",
      folder: own,
    });
  });

  it("an own GitHub its folder or Satellite's proof doesn't vouch for is signed out without asking gh", async () => {
    const own = await mkdtemp(join(tmpdir(), "satellite-gh-"));
    const overlay: Overlay = { set: { GH_CONFIG_DIR: own }, remove: [], gitConfig: [] };
    vi.mocked(runTool).mockImplementation((tool, args) =>
      Promise.resolve(
        tool === "gh" && args[0] === "--version"
          ? ran(0, "gh version 2.75.0\n")
          : ran(0, "github.com\n  ✓ Logged in to github.com account octo-home (keyring)\n"),
      ),
    );
    const reader = createStatusReader({ folders, version: "0", show: (path) => path });
    const id = "6f1c2a7e-3b4d-4c5e-9f60-000000000001";
    expect((await reader.read(id, overlay, true, "octo-work")).gh).toEqual({
      state: "signed-out",
      folder: own,
      shown: own,
    });
    await writeFile(join(own, "hosts.yml"), "github.com:\n    user: octo-work\n");
    expect((await reader.read(id, overlay, true)).gh).toMatchObject({ state: "signed-out" });
    expect((await reader.read(id, overlay, true, "octo-other")).gh).toMatchObject({
      state: "signed-out",
    });
    vi.mocked(exitOfTool).mockResolvedValueOnce(1);
    expect((await reader.read(id, overlay, true, "octo-work")).gh).toMatchObject({
      state: "signed-out",
    });
    const asked = vi.mocked(runTool).mock.calls.filter(([, args]) => args[0] === "auth");
    expect(asked).toHaveLength(0);
  });

  it("never shares a GitHub read made under another proof, and still runs one at a time", async () => {
    const own = await mkdtemp(join(tmpdir(), "satellite-gh-"));
    await writeFile(join(own, "hosts.yml"), "github.com:\n    user: octo-work\n");
    const overlay: Overlay = { set: { GH_CONFIG_DIR: own }, remove: [], gitConfig: [] };
    const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
    let running = 0;
    let most = 0;
    vi.mocked(runTool).mockImplementation(async (tool, args) => {
      if (tool !== "gh") return ran(1, "");
      if (args[0] === "--version") {
        running += 1;
        most = Math.max(most, running);
        await held;
        running -= 1;
        return ran(0, "gh version 2.75.0\n");
      }
      return ran(0, "github.com\n  ✓ Logged in to github.com account octo-work (keyring)\n");
    });
    const reader = createStatusReader({ folders, version: "0", show: (path) => path });
    const id = "6f1c2a7e-3b4d-4c5e-9f60-000000000001";
    const before = reader.read(id, overlay);
    const after = reader.read(id, overlay, false, "octo-work");
    release(undefined);
    expect((await before).gh).toMatchObject({ state: "signed-out" });
    expect((await after).gh).toMatchObject({ state: "signed-in", account: "octo-work" });
    expect(most).toBe(1);
  });

  it("a same part answers same without running anything", async () => {
    vi.mocked(runTool).mockResolvedValue(ran(1, ""));
    const overlay: Overlay = { set: {}, remove: [], gitConfig: [] };
    const reader = createStatusReader({ folders, version: "0" });
    const answer = await reader.read("6f1c2a7e-3b4d-4c5e-9f60-000000000001", overlay);
    expect(answer).toEqual({
      claude: { state: "same" },
      codex: { state: "same" },
      gh: { state: "same" },
      commits: null,
    });
    expect(runTool).not.toHaveBeenCalled();
  });
});

describe("readCodexAccount", () => {
  it("reads the email and plan from the app server", async () => {
    await standIn(`
      import { createInterface } from "node:readline";
      const lines = createInterface({ input: process.stdin });
      const seen = [];
      lines.on("line", (line) => {
        const message = JSON.parse(line);
        seen.push(message.method);
        if (message.id === 1) console.log(JSON.stringify({ id: 1, result: {} }));
        if (message.id === 2 && seen.join() === "initialize,initialized,account/read") {
          console.log(JSON.stringify({ method: "noise", params: {} }));
          console.log(JSON.stringify({
            id: 2,
            result: {
              account: { type: "chatgpt", email: "someone@example.com", planType: "plus" },
              requiresOpenaiAuth: true,
            },
          }));
        }
      });
      lines.on("close", () => process.exit(0));
      setInterval(() => undefined, 1000);
    `);
    expect(await readCodexAccount(emptyOverlay, { version: "0", timeoutMs: 5000 })).toEqual({
      account: "someone@example.com",
      detail: "Plus",
    });
  });

  it("a silent app server times out to undefined", async () => {
    await standIn(`
      process.stdin.on("end", () => process.exit(0)).resume();
      setInterval(() => undefined, 1000);
    `);
    expect(await readCodexAccount(emptyOverlay, { version: "0", timeoutMs: 300 })).toBe(undefined);
  });
});
