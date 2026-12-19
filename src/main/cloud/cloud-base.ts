import {
  CloudRefusal,
  createCloudClient,
  type CloudClient,
  type CloudSend,
} from "../../cloud/cloud-client.ts";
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
import { cloudProblem } from "./cloud-problem.ts";
import { ensureProject } from "./cloud-project.ts";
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
const stopMs = 20_000;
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
  try {
    return (await client.list(signal)).find(({ kind }) => kind === "base");
  } catch (error) {
    if (error instanceof CloudRefusal && error.status === 404) return undefined;
    throw error;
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
  let base: CloudBase = { state: "closed" };
  let working: CloudView["working"] = null;
  let problem: string | null = null;
  let following = new AbortController();
  let reading = 0;
  let job: Promise<void> = Promise.resolve();

  const connect = (id: string, signal: AbortSignal) => {
    const raw = vercel.sender(id);
    const send: CloudSend = (request) => raw({ ...request, signal });
    return { send, client: createCloudClient(send) };
  };

  const read = async (id: string, signal: AbortSignal): Promise<void> => {
    reading += 1;
    const turn = reading;
    let next: CloudBase;
    try {
      const copy = await find(connect(id, signal).client, signal);
      next = copy === undefined ? { state: "none" } : shown(copy);
    } catch (error) {
      next = { state: "unread", problem: cloudProblem(error) };
    }
    if (signal.aborted || working !== null || turn !== reading) return;
    base = next;
    changed();
  };

  const know = (signal: AbortSignal, next: CloudBase) => {
    if (!signal.aborted) base = next;
  };

  const finish = async (
    client: CloudClient,
    copy: CloudCopy,
    signal: AbortSignal,
  ): Promise<void> => {
    const installed = await readVersions(client, copy.session);
    const { region } = copy;
    know(
      signal,
      shown(await client.change(ref, { ...choices, installed }, { ...machine, region })),
    );
  };

  const rest = async (id: string, session: string): Promise<void> => {
    const { client } = connect(id, AbortSignal.timeout(stopMs));
    await client.list();
    await client.stop(session);
  };

  const start = (
    what: Exclude<CloudView["working"], null>,
    task: (id: string, signal: AbortSignal, use: (copy: CloudCopy) => void) => Promise<void>,
  ) => {
    const id = team;
    if (id === null) throw new BridgeFailure("refused", "Connect Vercel and pick a team first.");
    if (working !== null) {
      throw new BridgeFailure("limit", "The base sandbox is busy. Try again when it is done.");
    }
    const { signal } = following;
    working = what;
    problem = null;
    changed();
    job = (async () => {
      let used: string | undefined;
      let failed: string | null = null;
      try {
        await task(id, signal, ({ session }) => {
          used = session;
        });
      } catch (error) {
        failed = cloudProblem(error);
      }
      if (used !== undefined) await rest(id, used).catch(() => undefined);
      working = null;
      if (signal.aborted) {
        if (team !== null) void read(team, following.signal);
        return;
      }
      problem = failed;
      changed();
    })();
  };

  return {
    view: (): Omit<CloudView, "account"> => ({ base, working, problem }),
    follow(next: string | null): void {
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
      start("base", async (id, signal, use) => {
        const { send, client } = connect(id, signal);
        await ensureProject(send);
        const found = await find(client, signal);
        if (found !== undefined) {
          know(signal, shown(found));
          return;
        }
        const copy = await client.create(ref, choices, { ...machine, region });
        use(copy);
        know(signal, shown(copy));
        await finish(client, copy, signal);
      });
    },
    install(agent: AgentId): void {
      start(agent, async (id, signal, use) => {
        const { client } = connect(id, signal);
        const found = await find(client, signal);
        if (found === undefined) {
          know(signal, { state: "none" });
          throw new BridgeFailure("not-found", "The base sandbox is gone. Set it up again.");
        }
        const copy = await client.wake(found);
        use(copy);
        const run = await client.execute(copy.session, {
          command: "bash",
          args: ["-c", installScript(agent)],
          timeoutMs: installMs,
        });
        await finish(client, copy, signal);
        if (run.exitCode !== 0) {
          throw new BridgeFailure("failed", `${agentNames[agent]} didn't install. Try again.`);
        }
      });
    },
    async stop(): Promise<void> {
      following.abort();
      await job;
    },
  };
}
