import { setTimeout as delay } from "node:timers/promises";
import { CloudTrouble, type CloudClient } from "../../cloud/cloud-client.ts";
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
} from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { cloudInstallCommand } from "../platform/install-commands.ts";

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
const gone = "The base sandbox is gone. Set it up again.";
const unread =
  "What you added stays, but Satellite couldn't read which agents the base sandbox holds now. Open it again to read them.";
const pollMs = 1000;
const lateMs = 2000;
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

async function noteAgents(client: CloudClient, copy: CloudCopy): Promise<CloudBase> {
  const installed = await readVersions(client, copy.session);
  const { quiet, keep } = choices;
  return shown(
    await client.tune({ ...copy, installed }, { quiet, keep, network: machine.network }),
  );
}

export async function readBase(client: CloudClient, signal: AbortSignal): Promise<CloudBase> {
  const copy = (await client.list(signal)).find(({ kind }) => kind === "base");
  return copy === undefined ? { state: "none" } : shown(copy);
}

export async function restBase(client: CloudClient, signal: AbortSignal): Promise<void> {
  let copy = await find(client, signal);
  if (copy === undefined) {
    await delay(lateMs, undefined, { signal });
    copy = await find(client, signal);
  }
  if (copy?.state === "on" || copy?.state === "waking") await client.stop(copy.session);
}

export async function makeBase(
  client: CloudClient,
  region: CloudRegion,
  signal: AbortSignal,
  starting: () => void,
): Promise<CloudBase> {
  const found = await find(client, signal);
  const read = found !== undefined && Object.keys(found.installed).length > 0;
  if (read && found.state === "asleep") return shown(found);
  starting();
  return noteAgents(
    client,
    found === undefined
      ? await client.create(ref, choices, { ...machine, region })
      : await client.wake(found),
  );
}

export async function useBase(
  client: CloudClient | undefined,
  signal: AbortSignal,
  starting: () => void,
  used: () => Promise<void>,
): Promise<CloudBase> {
  const awake = async (): Promise<[CloudClient, CloudCopy]> => {
    const found = client === undefined ? undefined : await find(client, signal);
    if (client === undefined || found === undefined) throw new BridgeFailure("not-found", gone);
    starting();
    return [client, await client.wake(found)];
  };
  await awake();
  await used();
  try {
    return await noteAgents(...(await awake()));
  } catch (error) {
    if (signal.aborted || error instanceof CloudTrouble) throw error;
    console.error("Satellite couldn't read the base sandbox after its terminal closed", error);
    throw new BridgeFailure("failed", unread);
  }
}

export async function installAgent(
  client: CloudClient | undefined,
  agent: AgentId,
  signal: AbortSignal,
  starting: () => void,
): Promise<CloudBase> {
  const found = client === undefined ? undefined : await find(client, signal);
  if (client === undefined || found === undefined) {
    throw new BridgeFailure("not-found", gone);
  }
  starting();
  const copy = await client.wake(found);
  const run = await client.execute(copy.session, {
    command: "bash",
    args: ["-c", installScript(agent)],
    timeoutMs: installMs,
  });
  const next = await noteAgents(client, copy);
  if (run.exitCode === 0) return next;
  throw new BridgeFailure("failed", `${agentNames[agent]} didn't install. Try again.`);
}
