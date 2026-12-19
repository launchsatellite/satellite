import { z } from "zod";
import {
  cloudProject,
  copyName,
  copyOf,
  copyTags,
  sandboxRecord,
  unusedMs,
  type CloudCopy,
  type CopyChoices,
  type CopySize,
  type CopyRef,
} from "./cloud-copy.ts";
import { networkPolicy, type CloudNetwork } from "./network.ts";

export interface CloudRequest {
  readonly method: "GET" | "POST" | "PATCH" | "DELETE";
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: object;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}
export type CloudSend = (request: CloudRequest) => Promise<string>;
export interface CopyMachine {
  readonly size: CopySize;
  readonly region: string;
  readonly limitMs: number;
  readonly network: CloudNetwork;
  readonly variables?: Readonly<Record<string, string>>;
}
export interface CopyCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly folder?: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}
export interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}
export interface CopyRun {
  readonly session: string;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly running: boolean;
}
export interface TerminalPass {
  readonly url: string;
  readonly token: string;
}
export type CloudClient = ReturnType<typeof createCloudClient>;

export class CloudRefusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const memoryPerCpu = 2048;
const pageLimit = 50;
const pagesLimit = 20;
const outputChars = 8 * 1024 * 1024;
const sandboxes = "/v2/sandboxes";
const listed = z.object({
  sandboxes: z.array(z.unknown()).max(pageLimit),
  pagination: z.object({ next: z.string().max(4096).nullable() }),
});
const runRecord = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  status: z.string(),
  createdAt: z.number(),
  startedAt: z.number().optional(),
  timeout: z.number(),
});
const sandboxAnswer = z.object({ sandbox: sandboxRecord });
const runAnswer = z.object({ session: runRecord });
const savedAnswer = z.object({
  snapshot: z.object({ status: z.string(), expiresAt: z.number().optional() }),
});
const passAnswer = z.object({
  url: z.string().max(2048),
  token: z.string().regex(/^[A-Za-z0-9._~-]{16,512}$/),
});
const commandLine = z.union([
  z.object({ command: z.object({ exitCode: z.int().nullable() }) }),
  z.object({ stream: z.enum(["stdout", "stderr"]), data: z.string() }),
  z.object({ stream: z.literal("error") }),
]);

function parsed<T>(schema: z.ZodType<T>, text: string): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("Vercel answered with something Satellite can't read.");
  }
  const answer = schema.safeParse(value);
  if (!answer.success) throw new Error("Vercel answered with something Satellite can't read.");
  return answer.data;
}

function copyFrom(text: string): CloudCopy {
  const copy = copyOf(parsed(sandboxAnswer, text).sandbox);
  if (copy === undefined) throw new Error("That isn't a sandbox Satellite made.");
  return copy;
}

function runFrom(text: string): CopyRun {
  const { session } = parsed(runAnswer, text);
  const startedAt = session.startedAt ?? session.createdAt;
  return {
    session: session.id,
    startedAt,
    endsAt: startedAt + session.timeout,
    running: session.status === "running",
  };
}

function commandResult(text: string): CommandResult {
  const output = { stdout: "", stderr: "" };
  let exitCode: number | null = null;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const part = parsed(commandLine, line);
    if ("command" in part) exitCode = part.command.exitCode;
    else if (part.stream === "error") throw new Error("The command's output was cut off.");
    else output[part.stream] += part.data;
    if (output.stdout.length + output.stderr.length > outputChars) {
      throw new Error("The command printed more than Satellite reads.");
    }
  }
  if (exitCode === null) throw new Error("The command didn't finish.");
  return { exitCode, ...output };
}

function isWider(asked: CloudNetwork, given: CloudNetwork): boolean {
  if (asked.kind === "anywhere") return false;
  return given.kind === "anywhere" || given.hosts.some((host) => !asked.hosts.includes(host));
}

function resources(vcpus: CopySize): object {
  return { vcpus, memory: vcpus * memoryPerCpu };
}

function retention(keep: boolean): object {
  const expiration = keep ? 0 : unusedMs;
  return {
    snapshotExpiration: expiration,
    keepLastSnapshots: { count: 1, expiration, deleteEvicted: true },
  };
}

function shape(ref: CopyRef, choices: CopyChoices, machine: CopyMachine): object {
  return {
    name: copyName(ref),
    ports: [],
    persistent: true,
    timeout: machine.limitMs,
    resources: resources(machine.size),
    region: machine.region,
    networkPolicy: networkPolicy(machine.network),
    env: machine.variables ?? {},
    tags: copyTags(ref, choices),
    ...retention(choices.keep),
  };
}

export function createCloudClient(send: CloudSend, projectId: string = cloudProject) {
  const sandboxPath = (ref: CopyRef) => `${sandboxes}/${copyName(ref)}`;
  const runPath = (session: string) => `${sandboxes}/sessions/${encodeURIComponent(session)}`;

  const confined = async (answer: string, asked: CloudNetwork): Promise<CloudCopy> => {
    const copy = copyFrom(answer);
    if (!isWider(asked, copy.network)) return copy;
    await send({ method: "POST", path: `${runPath(copy.session)}/stop`, body: {} });
    throw new Error(
      "Vercel gave this copy a wider network than you chose, so Satellite stopped it.",
    );
  };

  return {
    async list(signal?: AbortSignal): Promise<CloudCopy[]> {
      const copies: CloudCopy[] = [];
      let cursor: string | null = "";
      for (let page = 0; cursor !== null; page += 1) {
        if (page === pagesLimit)
          throw new Error("This project holds more sandboxes than Satellite reads.");
        const answer: z.output<typeof listed> = parsed(
          listed,
          await send({
            method: "GET",
            path: sandboxes,
            query: {
              project: projectId,
              limit: String(pageLimit),
              ...(cursor === "" ? {} : { cursor }),
            },
            ...(signal === undefined ? {} : { signal }),
          }),
        );
        for (const record of answer.sandboxes) {
          const known = sandboxRecord.safeParse(record);
          const copy = known.success ? copyOf(known.data) : undefined;
          if (copy !== undefined) copies.push(copy);
        }
        cursor = answer.pagination.next;
      }
      return copies;
    },
    async create(ref: CopyRef, choices: CopyChoices, machine: CopyMachine): Promise<CloudCopy> {
      return confined(
        await send({
          method: "POST",
          path: "/v3/sandboxes",
          body: { projectId, ...shape(ref, choices, machine) },
        }),
        machine.network,
      );
    },
    async fork(
      source: CopyRef,
      ref: CopyRef,
      choices: CopyChoices,
      machine: CopyMachine,
    ): Promise<CloudCopy> {
      return confined(
        await send({
          method: "POST",
          path: `${sandboxPath(source)}/fork`,
          query: { projectId },
          body: shape(ref, choices, machine),
        }),
        machine.network,
      );
    },
    async wake(ref: CopyRef): Promise<CloudCopy> {
      return copyFrom(
        await send({
          method: "GET",
          path: sandboxPath(ref),
          query: { projectId, resume: "true" },
        }),
      );
    },
    async change(
      ref: CopyRef,
      choices: CopyChoices,
      machine: Pick<CopyMachine, "size" | "region" | "limitMs" | "network">,
    ): Promise<CloudCopy> {
      return confined(
        await send({
          method: "PATCH",
          path: sandboxPath(ref),
          query: { projectId },
          body: {
            timeout: machine.limitMs,
            resources: resources(machine.size),
            region: machine.region,
            networkPolicy: networkPolicy(machine.network),
            tags: copyTags(ref, choices),
            ...retention(choices.keep),
          },
        }),
        machine.network,
      );
    },
    async remove(ref: CopyRef): Promise<void> {
      await send({
        method: "DELETE",
        path: sandboxPath(ref),
        query: { projectId, deleteOrphanSnapshots: "true" },
      });
    },
    async savedUntil(saved: string): Promise<number | null> {
      const { snapshot } = parsed(
        savedAnswer,
        await send({ method: "GET", path: `${sandboxes}/snapshots/${encodeURIComponent(saved)}` }),
      );
      if (snapshot.status !== "created") throw new Error("That copy's saved files are gone.");
      return snapshot.expiresAt ?? null;
    },
    async run(session: string): Promise<CopyRun> {
      return runFrom(await send({ method: "GET", path: runPath(session) }));
    },
    async stop(session: string): Promise<void> {
      await send({ method: "POST", path: `${runPath(session)}/stop`, body: {} });
    },
    async extend(session: string, ms: number): Promise<CopyRun> {
      return runFrom(
        await send({
          method: "POST",
          path: `${runPath(session)}/extend-timeout`,
          body: { duration: ms },
        }),
      );
    },
    async execute(session: string, command: CopyCommand): Promise<CommandResult> {
      return commandResult(
        await send({
          method: "POST",
          path: `${runPath(session)}/cmd`,
          timeoutMs: command.timeoutMs + 10_000,
          ...(command.signal === undefined ? {} : { signal: command.signal }),
          body: {
            command: command.command,
            args: command.args,
            ...(command.folder === undefined ? {} : { cwd: command.folder }),
            timeout: command.timeoutMs,
            wait: true,
            logs: true,
          },
        }),
      );
    },
    async terminalPass(session: string): Promise<TerminalPass> {
      return parsed(
        passAnswer,
        await send({ method: "POST", path: `${runPath(session)}/interactive`, body: {} }),
      );
    },
  };
}
