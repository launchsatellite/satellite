import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { claudeArgs, hookEventsOf } from "../../main/sessions/claude-launch.ts";
import { codexArgs } from "../../main/sessions/codex-launch.ts";
import { grokArgs } from "../../main/sessions/grok-launch.ts";
import { readHookEvent } from "../../main/sessions/hook-listener.ts";
import { createReportReader, supportReply } from "../../main/sessions/status-reports.ts";
import { versionNumber } from "../../main/tools/tool-version.ts";
import type { WorkspaceFolder } from "../../main/workspaces/worktree-nesting.ts";
import {
  agentId,
  type AgentId,
  agentKey,
  copySessionsLimit,
  sessionProgram,
  workspaceKey,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { type CopySession, type KitCall } from "../kit-calls.ts";
import { hookName, logEvent, readStory } from "./kit-events.ts";
import { dropFolder, home, kitHome, readJson, sessionsFolder, writeJson } from "./kit-folders.ts";
import { readVariables } from "./kit-project.ts";
import { run } from "./kit-run.ts";

type Open = KitCall<"open">;
type SessionRecord = z.output<typeof sessionRecord>;
interface Pane {
  readonly pid: number;
  readonly activeAt: number;
  readonly createdAt: number;
  readonly title: string;
}

const sessionRecord = z.object({
  id: z.uuid(),
  program: sessionProgram,
  agent: agentKey.nullable(),
  workspace: workspaceKey,
  command: z.array(z.string()).nullable(),
  createdAt: z.int().nonnegative(),
  boot: z.string(),
});
const reports = new Set(["codex", "grok", "custom"]);
const titleChars = 200;
const quietMs = 15_000;
const placedQuietMs = 10 * 60_000;
const configFile = join(kitHome, "tmux.conf");
const tmuxConfig = `set -g status off
set -g prefix None
set -g mouse on
set -sg escape-time 0
set -g history-limit 20000
set -g default-terminal "tmux-256color"
set -as terminal-features ",xterm-256color:RGB:hyperlinks"
set -g extended-keys on
set -g focus-events on
set -g window-size latest
set -g set-titles on
set -g set-titles-string "#{pane_title}"
set -g exit-empty off
unbind-key -a
unbind-key -q -n MouseDown3Pane
unbind-key -q -n M-MouseDown3Pane
set-hook -g session-closed "run-shell -b 'sleep 10 && ! tmux -L satellite has-session -t =#{hook_session_name} 2>/dev/null && touch ${sessionsFolder}/#{hook_session_name}/ended 2>/dev/null || true'"
`;
const startFromFile =
  'while IFS= read -r -d "" word; do set -- "$@" "$word"; done < "$1"; shift; unset word; while [[ -n $1 ]]; do export "$1"; shift; done; shift; exec "$@"';
const signInThenUse = 'gh auth login --hostname github.com --git-protocol https && exec "$@"';
const paneFormat = [
  "#{session_name}",
  "#{pane_pid}",
  "#{window_activity}",
  "#{session_created}",
  "#{pane_title}",
].join("\t");

function tmuxArgs(...args: string[]): string[] {
  return ["-u", "-L", "satellite", "-f", configFile, ...args];
}

function bootId(): Promise<string> {
  return readFile("/proc/sys/kernel/random/boot_id", "utf8").then(
    (text) => text.trim(),
    () => "unknown",
  );
}

function endedFile(id: string): string {
  return join(sessionsFolder, id, "ended");
}

function launchFile(id: string): string {
  return join(sessionsFolder, id, "launch");
}

function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

async function holdsConversation(conversation: string): Promise<boolean> {
  const projects = join(home, ".claude", "projects");
  const folders = await readdir(projects).catch(() => []);
  const held = folders.map((folder) => exists(join(projects, folder, `${conversation}.jsonl`)));
  return (await Promise.all(held)).includes(true);
}

function recordFile(id: string): string {
  return join(sessionsFolder, id, "session.json");
}

function kitCommand(verb: string, call: object): string {
  const node = process.execPath.replaceAll("'", "");
  return `'${node}' '${process.argv[1] ?? ""}' ${verb} '${JSON.stringify(call)}'`;
}

async function panes(): Promise<Map<string, Pane>> {
  const listed = await run("tmux", tmuxArgs("list-panes", "-a", "-F", paneFormat));
  const found = new Map<string, Pane>();
  if (listed.exitCode !== 0) return found;
  for (const line of listed.stdout.split("\n")) {
    const [name = "", pid = "", active = "", created = "", ...title] = line.split("\t");
    if (name === "" || found.has(name)) continue;
    const shown = title.join(" ");
    found.set(name, {
      pid: Number(pid),
      activeAt: Number(active) * 1000,
      createdAt: Number(created) * 1000,
      title: shown === hostname() ? "" : visibleText(shown).slice(0, titleChars),
    });
  }
  return found;
}

async function records(): Promise<SessionRecord[]> {
  const ids = await readdir(sessionsFolder).catch(() => []);
  const read = await Promise.all(ids.map((id) => readJson(recordFile(id), sessionRecord)));
  return read
    .filter((record) => record !== undefined)
    .toSorted((a, b) => a.createdAt - b.createdAt)
    .slice(0, copySessionsLimit);
}

async function dropEnded(): Promise<void> {
  const [all, open, boot] = await Promise.all([records(), panes(), bootId()]);
  if (all.length < copySessionsLimit) return;
  for (const { id, program, boot: started } of all) {
    if (open.has(id)) continue;
    const isOver = program === "shell" || started === boot || (await exists(endedFile(id)));
    if (isOver) await dropFolder(join(sessionsFolder, id));
  }
}

async function claudeSettings(id: string): Promise<string> {
  const file = join(sessionsFolder, id, "settings.json");
  const { exitCode, stdout } = await run("bash", ["-lc", "exec claude --version"]);
  const version =
    exitCode === 0 ? versionNumber(stdout.trim().split("\n").at(-1) ?? "") : undefined;
  const hooks = Object.fromEntries(
    hookEventsOf(version).map((name) => [
      name,
      [{ hooks: [{ type: "command", command: kitCommand("hook", { id, name }), timeout: 5 }] }],
    ]),
  );
  await writeFile(file, JSON.stringify({ hooks }), { mode: 0o600 });
  return file;
}

async function launchOf(call: Open, resumed: boolean): Promise<string[]> {
  const message = call.firstMessage ?? undefined;
  switch (call.program) {
    case "claude": {
      const settings = await claudeSettings(call.id);
      const { conversation } = await readStory(call.id, call.workspace, []);
      const start =
        resumed && conversation !== null && (await holdsConversation(conversation))
          ? ({ kind: "resume", sessionId: conversation } as const)
          : ({
              kind: "new",
              sessionId: randomUUID(),
              ...(message === undefined ? {} : { firstMessage: message }),
            } as const);
      return ["claude", ...claudeArgs(start, settings)];
    }
    case "codex":
      return [
        "codex",
        ...codexArgs(resumed ? { kind: "resume" } : { kind: "new", firstMessage: message }),
      ];
    case "grok":
      return ["grok", ...grokArgs(message)];
    case "custom":
      return call.command ?? [];
    case "github":
      return [
        ...["bash", "-c", signInThenUse, "satellite"],
        ...[process.execPath, process.argv[1] ?? "", "account", "{}"],
      ];
    case "shell":
      return ["bash", "-l"];
  }
}

async function isInstalled(program: string): Promise<boolean> {
  return (await run("bash", ["-lc", 'command -v -- "$1"', "satellite", program])).exitCode === 0;
}

export async function installedAgents(): Promise<AgentId[]> {
  const found = await Promise.all(agentId.options.map(isInstalled));
  return agentId.options.filter((_, index) => found[index]);
}

export async function openSession(
  call: Open,
  folders: readonly WorkspaceFolder[],
): Promise<number> {
  const folder =
    call.program === "github" ? home : folders.find(({ key }) => key === call.workspace)?.path;
  if (folder === undefined) throw new Error("That worktree is gone from this copy.");
  const open = (await panes()).has(call.id);
  const known = await readJson(recordFile(call.id), sessionRecord);
  if (call.attach === true && (!open || known === undefined)) {
    throw new Error("That session was closed, so Satellite didn't start it again.");
  }
  await writeFile(configFile, tmuxConfig, { mode: 0o600 });
  const command = call.command ?? known?.command ?? null;
  if (!open) {
    if (call.program === "custom" && command === null) {
      throw new Error("That agent isn't saved in Settings on this computer.");
    }
    if (known === undefined) await dropEnded();
    if (known === undefined && (await records()).length >= copySessionsLimit) {
      throw new Error("This copy already holds 40 sessions. Close one first.");
    }
    await mkdir(join(sessionsFolder, call.id), { recursive: true, mode: 0o700 });
    const launch = await launchOf({ ...call, command }, known !== undefined);
    const [program = ""] = launch;
    if (!(await isInstalled(program))) {
      if (known === undefined) await dropFolder(join(sessionsFolder, call.id));
      throw new Error(`${visibleText(program)} isn't installed in this copy.`);
    }
    await logEvent(call.id, { name: "Unreported" }, null);
    await dropFolder(endedFile(call.id));
    const variables = call.program === "github" ? [] : await readVariables();
    const words = [...variables.map(({ name, value }) => `${name}=${value}`), "", ...launch];
    await writeFile(launchFile(call.id), words.map((word) => `${word}\0`).join(""), {
      mode: 0o600,
    });
    const started = await run(
      "tmux",
      tmuxArgs(
        "new-session",
        "-d",
        "-s",
        call.id,
        "-c",
        folder,
        "-x",
        "120",
        "-y",
        "40",
        "--",
        "bash",
        "-lc",
        startFromFile,
        "satellite",
        launchFile(call.id),
        ...(reports.has(call.program)
          ? [";", "pipe-pane", "-t", `=${call.id}:`, kitCommand("listen", { id: call.id })]
          : []),
      ),
    );
    if (started.exitCode !== 0 && !(await panes()).has(call.id)) {
      throw new Error("That session couldn't start in this copy.");
    }
  }
  if (!open || known === undefined) {
    await writeJson(recordFile(call.id), {
      id: call.id,
      program: call.program,
      agent: call.agent,
      workspace: call.workspace,
      command: call.firstMessage === null ? command : null,
      createdAt: known?.createdAt ?? Date.now(),
      boot: await bootId(),
    });
  }
  const attached = spawnSync("tmux", tmuxArgs("attach-session", "-t", `=${call.id}`), {
    stdio: "inherit",
  });
  return attached.status ?? 1;
}

export async function closeSession(id: string): Promise<void> {
  await run("tmux", tmuxArgs("kill-session", "-t", `=${id}`));
  await dropFolder(join(sessionsFolder, id));
}

export async function hearHook(id: string, name: string, body: string): Promise<void> {
  const event = hookName(name);
  if (event === undefined) return;
  const heard = readHookEvent(event, body);
  await logEvent(id, heard.event, heard.sessionId);
}

export async function hearKey({ id, name, since }: KitCall<"key">): Promise<void> {
  await logEvent(id, { name, since }, null);
}

export async function listen(id: string): Promise<void> {
  const read = createReportReader();
  let last: string | undefined;
  for await (const chunk of process.stdin.setEncoding("utf8")) {
    const { status, asked } = read(String(chunk));
    if (asked) {
      const hex = [...Buffer.from(supportReply)].map((byte) => byte.toString(16).padStart(2, "0"));
      await run("tmux", tmuxArgs("send-keys", "-t", `=${id}:`, "-H", ...hex));
    }
    if (status === undefined || status === last) continue;
    last = status;
    await logEvent(
      id,
      status === "unseen" ? { name: "Unreported" } : { name: "Reported", status },
      null,
    );
  }
}

export async function sessionRoots() {
  const open = await panes();
  return (await records()).flatMap(({ id, workspace, program }) => {
    const pane = open.get(id);
    return pane === undefined
      ? []
      : [{ id, workspace, pid: pane.pid, createdAt: pane.createdAt, shell: program === "shell" }];
  });
}

export async function readSessions(folders: readonly WorkspaceFolder[]): Promise<CopySession[]> {
  const [open, known, boot] = await Promise.all([panes(), records(), bootId()]);
  const now = Date.now();
  return Promise.all(
    known.map(async (record): Promise<CopySession> => {
      const pane = open.get(record.id);
      const story = await readStory(record.id, record.workspace, folders);
      const activeAt = Math.max(pane?.activeAt ?? 0, story.at, record.createdAt);
      const placed = story.places.some(({ active }) => active);
      const silent =
        story.state.status === "working" &&
        !story.reported &&
        now - activeAt > (placed ? placedQuietMs : quietMs);
      const ended = record.boot === boot || (await exists(endedFile(record.id)));
      return {
        id: record.id,
        program: record.program,
        agent: record.agent,
        workspace: record.workspace,
        title: pane?.title ?? "",
        state: pane !== undefined ? "running" : ended ? "ended" : "asleep",
        status: pane === undefined ? "stopped" : silent ? "idle" : story.state.status,
        failure: story.state.failure ?? null,
        reported: story.reported,
        since: story.since,
        activeAt,
        createdAt: record.createdAt,
        places: pane === undefined ? [] : [...story.places],
      };
    }),
  );
}
