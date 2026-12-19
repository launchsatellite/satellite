import { setTimeout as delay } from "node:timers/promises";
import { createCloudClient, type CloudClient, type CloudSend } from "../../cloud/cloud-client.ts";
import {
  baseId,
  minuteMs,
  type CloudCopy,
  type CopyChoices,
  type CopyRef,
  type InstalledAgents,
} from "../../cloud/cloud-copy.ts";
import { agentNames } from "../../shared/agent-names.ts";
import {
  agentId,
  type AgentId,
  type CloudBase,
  type CloudRegion,
  type CloudView,
} from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../bridge/registry.ts";
import { cloudInstallCommand } from "../platform/install-commands.ts";
import { cloudProblem, problemChars } from "./cloud-problem.ts";
import { ensureProject, findProject } from "./cloud-project.ts";
import type { Vercel } from "./vercel-command.ts";

const ref: CopyRef = { kind: "base", id: baseId };
const choices: CopyChoices = {
  repository: null,
  agent: "claude",
  quiet: "15m",
  keep: true,
  unpushed: "",
};
const machine = { size: 2, limitMs: 15 * minuteMs, network: { kind: "anywhere" } } as const;
const versionMs = minuteMs;
const installMs = 5 * minuteMs;
const restMs = 40_000;
const pollMs = 1000;
const lateMs = 2000;
const stillOn = "The base sandbox may still be on. It stops by itself within 15 minutes.";
const versionsScript = `for agent in ${agentId.options.join(" ")}; do printf '%s %s\\n' "$agent" "$(timeout 15 "$agent" --version 2>/dev/null </dev/null | head -n 1)"; done`;
const versionLine = /^(\w+) .*?(\d+\.\d+\.\d+[0-9A-Za-z.+-]*)/;

function installScript(agent: AgentId): string {
  return `set -o pipefail; if command -v ${agent} >/dev/null; then ${agent} update; else ${cloudInstallCommand(agent)}; fi`;
}

function shown({ region, installed }: CloudCopy): CloudBase {
  const { claude = null, codex = null, grok = null } = installed;
  return { state: "ready", region, agents: { claude, codex, grok } };
}

async function find(client: CloudClient, signal: AbortSignal): Promise<CloudCopy | undefined> {
  for (;;) {
    const copy = (await client.list(signal)).find(({ kind }) => kind === "base");
    if (copy?.state !== "stopping") return copy;
    await delay(pollMs, undefined, { signal });
  }
}

async function readVersions(client: CloudClient, session: string): Promise<InstalledAgents> {
  const run = await client.execute(session, {
    command: "bash",
    args: ["-c", versionsScript],
    timeoutMs: versionMs,
  });
  return Object.fromEntries(
    run.stdout.split("\n").flatMap((line) => {
      const [, name, version] = versionLine.exec(line) ?? [];
      const agent = agentId.safeParse(name);
      return agent.success && version !== undefined ? [[agent.data, version]] : [];
    }),
  );
}

export function createCloudBase(vercel: Vercel, changed: () => void) {
  let team: string | null = null;
  let unsure = false;
  let base: CloudBase = { state: "closed" };
  let working: CloudView["working"] = null;
  let problem: string | null = null;
  let following = new AbortController();
  let reading = 0;
  let job: Promise<void> = Promise.resolve();

  const sender = (id: string, signal: AbortSignal): CloudSend => {
    const send = vercel.sender(id);
    return (request) => send({ ...request, signal });
  };

  const clientOf = async (id: string, signal: AbortSignal): Promise<CloudClient | undefined> => {
    const send = sender(id, signal);
    const project = await findProject(send);
    return project === undefined ? undefined : createCloudClient(send, project.id);
  };

  const read = async (id: string, signal: AbortSignal): Promise<void> => {
    reading += 1;
    const turn = reading;
    let next: CloudBase;
    try {
      const client = await clientOf(id, signal);
      const copies = client === undefined ? [] : await client.list(signal);
      const copy = copies.find(({ kind }) => kind === "base");
      next = copy === undefined ? { state: "none" } : shown(copy);
    } catch (error) {
      if (signal.aborted) return;
      next = { state: "unread", problem: cloudProblem(error) };
    }
    if (signal.aborted || turn !== reading) return;
    base = next;
    changed();
  };

  const rest = async (id: string): Promise<void> => {
    const signal = AbortSignal.timeout(restMs);
    const client = await clientOf(id, signal);
    if (client === undefined) return;
    let copy = await find(client, signal);
    if (copy === undefined) {
      await delay(lateMs, undefined, { signal });
      copy = await find(client, signal);
    }
    if (copy?.state === "on" || copy?.state === "waking") await client.stop(copy.session);
  };

  const start = (
    what: Exclude<CloudView["working"], null>,
    task: (id: string, signal: AbortSignal, starting: () => void) => Promise<CloudBase>,
  ) => {
    const id = team;
    if (id === null) throw new BridgeFailure("refused", "Connect Vercel and pick a team first.");
    if (unsure) {
      throw new BridgeFailure("failed", "Satellite couldn't check who is on that team. Try again.");
    }
    if (working !== null) {
      throw new BridgeFailure("limit", "The base sandbox is busy. Try again when it is done.");
    }
    const { signal } = following;
    reading += 1;
    working = what;
    problem = null;
    changed();
    job = (async () => {
      const run = { started: false };
      const failures: string[] = [];
      try {
        const next = await task(id, signal, () => {
          run.started = true;
        });
        if (!signal.aborted) base = next;
      } catch (error) {
        if (!signal.aborted) failures.push(cloudProblem(error));
      }
      if (run.started) {
        await rest(id).catch((error: unknown) => {
          console.error("Satellite could not stop the base sandbox", error);
          failures.unshift(stillOn);
        });
      }
      working = null;
      if (!signal.aborted && failures.length > 0) {
        problem = failures.join(" ").slice(0, problemChars);
      }
      changed();
      if (team !== null && (signal.aborted || failures.length > 0))
        void read(team, following.signal);
    })();
  };

  const use = async (
    client: CloudClient,
    copy: CloudCopy,
    prepare: (session: string) => Promise<void> = () => Promise.resolve(),
  ): Promise<CloudBase> => {
    await prepare(copy.session);
    const installed = await readVersions(client, copy.session);
    const { region } = copy;
    return shown(await client.change(ref, { ...choices, installed }, { ...machine, region }));
  };

  return {
    view: (): Omit<CloudView, "account"> => ({ base, working, problem }),
    follow(next: string | null | undefined): void {
      unsure = next === undefined;
      if (next === undefined) return;
      if (next !== team) {
        following.abort();
        following = new AbortController();
        team = next;
        problem = null;
        base = { state: next === null ? "closed" : "reading" };
      }
      if (next !== null && working === null) void read(next, following.signal);
    },
    setUp(region: CloudRegion): void {
      start("base", async (id, signal, starting) => {
        const send = sender(id, signal);
        const client = createCloudClient(send, await ensureProject(send));
        const found = await find(client, signal);
        const read = found !== undefined && Object.keys(found.installed).length > 0;
        if (read && found.state === "asleep") return shown(found);
        starting();
        return use(
          client,
          found === undefined
            ? await client.create(ref, choices, { ...machine, region })
            : await client.wake(found),
        );
      });
    },
    install(agent: AgentId): void {
      start(agent, async (id, signal, starting) => {
        const client = await clientOf(id, signal);
        const found = client === undefined ? undefined : await find(client, signal);
        if (client === undefined || found === undefined) {
          throw new BridgeFailure("not-found", "The base sandbox is gone. Set it up again.");
        }
        starting();
        let exitCode = 0;
        const next = await use(client, await client.wake(found), async (session) => {
          const run = await client.execute(session, {
            command: "bash",
            args: ["-c", installScript(agent)],
            timeoutMs: installMs,
          });
          ({ exitCode } = run);
        });
        if (exitCode === 0) return next;
        throw new BridgeFailure("failed", `${agentNames[agent]} didn't install. Try again.`);
      });
    },
    settled: (): Promise<void> => job,
    async stop(): Promise<void> {
      following.abort();
      await job;
    },
  };
}
