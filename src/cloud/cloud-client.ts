import { z } from "zod";
import {
  cloudProject,
  copyName,
  copyOf,
  copyTags,
  sandboxRecord,
  vercelId,
  unusedMs,
  type CloudCopy,
  type CopyChoices,
  type CopySize,
  type CopyRef,
  type QuietTime,
} from "./cloud-copy.ts";
import type { CloudNetwork } from "../shared/cloud-choices.ts";
import { isWithin, networkOf, networkPolicy } from "./network.ts";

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
export interface CopyTuning {
  readonly quiet?: QuietTime | undefined;
  readonly keep?: boolean | undefined;
  readonly network?: CloudNetwork | undefined;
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

export class CloudTrouble extends Error {
  readonly undone: boolean;
  readonly madeAt: number | null;
  constructor(
    message: string,
    options: ErrorOptions & { undone?: boolean; madeAt?: number | null } = {},
  ) {
    super(message, options);
    this.undone = options.undone ?? false;
    this.madeAt = options.madeAt ?? null;
  }
}

export class CopyReplaced extends Error {}

const isRefusal = (error: unknown) =>
  error instanceof CloudRefusal && error.status >= 400 && error.status < 500;

class Unconfirmed extends Error {
  readonly session: string | undefined;
  readonly madeAt: number | null;
  constructor(session: string | undefined, madeAt: number | null) {
    super("Satellite couldn't confirm that copy. Check it on vercel.com.");
    this.session = session;
    this.madeAt = madeAt;
  }
}

const memoryPerCpu = 2048;
const stoppedStatus = 410;
const pageLimit = 50;
const pagesLimit = 20;
const goneStatus = 404;
const outputChars = 8 * 1024 * 1024;
const sandboxes = "/v2/sandboxes";
const terminalUrl = /^wss:\/\/[a-z0-9-]+\.vercel\.run\//;
const wider = "Vercel gave this copy a wider network than you chose";
const unconfirmed = "Satellite couldn't confirm that copy";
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
  networkPolicy: z.unknown().optional(),
});
const namedAnswer = z.object({
  sandbox: z.looseObject({
    name: z.string().max(256),
    currentSessionId: vercelId.optional().catch(undefined),
    createdAt: z.number().optional().catch(undefined),
  }),
});
const runAnswer = z.object({ session: runRecord });
const savedAnswer = z.object({
  snapshot: z.object({ status: z.string(), expiresAt: z.number().optional() }),
});
const passAnswer = z.object({
  url: z.string().max(2048).regex(terminalUrl),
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

function runNetwork(text: string): CloudNetwork {
  try {
    return networkOf(parsed(runAnswer, text).session.networkPolicy);
  } catch {
    return { kind: "anywhere" };
  }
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

function chosenNetwork({ confined }: CloudCopy): CloudNetwork {
  return confined ? { kind: "listed", hosts: [] } : { kind: "anywhere" };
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
    tags: copyTags(ref, choices, machine.network),
    ...retention(choices.keep),
  };
}

export function createCloudClient(
  send: CloudSend,
  projectId: string = cloudProject,
  undoSend: CloudSend = send,
) {
  const runs = new Set<string>();
  const saves = new Set<string>();
  const sandboxPath = (ref: CopyRef) => `${sandboxes}/${copyName(ref)}`;

  const remember = (copy: CloudCopy): CloudCopy => {
    runs.add(copy.session);
    if (copy.saved !== null) saves.add(copy.saved);
    return copy;
  };

  const runPath = (session: string) => {
    if (!runs.has(session)) throw new Error("That isn't a run of a copy Satellite read.");
    return `${sandboxes}/sessions/${session}`;
  };

  const stopBy = async (session: string, by: CloudSend): Promise<boolean> => {
    try {
      await by({ method: "POST", path: `${runPath(session)}/stop`, body: {} });
      return true;
    } catch (error) {
      if (!(error instanceof CloudRefusal && error.status === stoppedStatus)) throw error;
      return false;
    }
  };

  const stop = (session: string) => stopBy(session, send);
  const stopNow = (session: string) => stopBy(session, undoSend);

  const drop = async (ref: CopyRef, madeAt: number | null, by: CloudSend): Promise<void> => {
    if (madeAt === null && ref.kind !== "project") {
      throw new Error("Satellite can't tell which copy that is, so it left it.");
    }
    if (madeAt !== null) {
      const answer = await by({ method: "GET", path: sandboxPath(ref), query: { projectId } });
      const { sandbox } = parsed(namedAnswer, answer);
      if (sandbox.name !== copyName(ref) || sandbox.createdAt !== madeAt) {
        throw new CopyReplaced("That copy changed meanwhile. Try again.");
      }
    }
    await by({
      method: "DELETE",
      path: sandboxPath(ref),
      query: { projectId, deleteOrphanSnapshots: "true" },
    });
  };

  const copyFrom = (ref: CopyRef, text: string): CloudCopy => {
    const { sandbox } = parsed(namedAnswer, text);
    if (sandbox.name !== copyName(ref)) throw new Error("Vercel answered with another sandbox.");
    const known = sandboxRecord.safeParse(sandbox);
    const copy = known.success ? copyOf(known.data) : undefined;
    if (copy !== undefined) return remember(copy);
    const session = sandbox.currentSessionId;
    if (session !== undefined) runs.add(session);
    throw new Unconfirmed(session, sandbox.createdAt ?? null);
  };

  const giveUp = async (
    reason: string,
    undone: "stopped" | "removed",
    undo: () => Promise<unknown>,
    madeAt: number | null = null,
  ): Promise<never> => {
    try {
      await undo();
    } catch {
      throw new CloudTrouble(`${reason}, and it may still be running. Stop it on vercel.com.`, {
        madeAt,
      });
    }
    throw new CloudTrouble(`${reason}, so Satellite ${undone} it.`, { undone: true, madeAt });
  };

  const made = async (ref: CopyRef, text: string, asked: CloudNetwork): Promise<CloudCopy> => {
    let copy: CloudCopy;
    try {
      copy = copyFrom(ref, text);
    } catch (error) {
      if (!(error instanceof Unconfirmed)) throw error;
      const { madeAt } = error;
      return giveUp(unconfirmed, "removed", () => drop(ref, madeAt, undoSend), madeAt);
    }
    const { madeAt } = copy;
    return isWithin(copy.network, asked)
      ? copy
      : giveUp(wider, "removed", () => drop(ref, madeAt, undoSend), madeAt);
  };

  const changed = async (ref: CopyRef, text: string): Promise<CloudCopy> => {
    try {
      return copyFrom(ref, text);
    } catch (error) {
      if (!(error instanceof Unconfirmed) || error.session === undefined) throw error;
      const { session } = error;
      return giveUp(unconfirmed, "stopped", () => stopNow(session));
    }
  };

  const confineRun = async (session: string, asked: CloudNetwork): Promise<void> => {
    let answer: string;
    try {
      answer = await send({
        method: "POST",
        path: `${runPath(session)}/network-policy`,
        body: networkPolicy(asked),
      });
    } catch (error) {
      if (error instanceof CloudRefusal && error.status === stoppedStatus) return;
      const kept = await send({ method: "GET", path: runPath(session) }).then(
        runNetwork,
        (): CloudNetwork => ({ kind: "anywhere" }),
      );
      if (isWithin(kept, asked) && isWithin(asked, kept)) return;
      if (!isWithin(kept, asked)) {
        return giveUp(
          "Vercel didn't confirm that the copy that is on has the new network",
          "stopped",
          () => stopNow(session),
        );
      }
      throw new CloudTrouble(
        "The copy that is on kept its old network. Stop it and wake it to use the new one.",
        { cause: error },
      );
    }
    if (!isWithin(runNetwork(answer), asked)) {
      await giveUp(wider, "stopped", () => stopNow(session));
    }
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
          if (copy !== undefined) copies.push(remember(copy));
        }
        cursor = answer.pagination.next;
      }
      return copies;
    },
    async create(ref: CopyRef, choices: CopyChoices, machine: CopyMachine): Promise<CloudCopy> {
      return made(
        ref,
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
      return made(
        ref,
        await send({
          method: "POST",
          path: `${sandboxPath(source)}/fork`,
          query: { projectId },
          body: shape(ref, choices, machine),
        }),
        machine.network,
      );
    },
    async wake(copy: CopyRef & Pick<CloudCopy, "network">): Promise<CloudCopy> {
      const query = { projectId, resume: "true" };
      const answer = await send({ method: "GET", path: sandboxPath(copy), query });
      const woken = await changed(copy, answer);
      const open = woken.confined && woken.network.kind === "anywhere";
      if (!open && isWithin(woken.network, copy.network)) return woken;
      return giveUp(wider, "stopped", () => stopNow(woken.session));
    },
    async tune(copy: CloudCopy, { quiet, keep, network }: CopyTuning): Promise<CloudCopy> {
      const choices = { ...copy, quiet: quiet ?? copy.quiet, keep: keep ?? copy.keep };
      const narrows = network !== undefined && !isWithin(copy.network, network);
      const runs = copy.state === "on" || copy.state === "waking";
      let tuned: CloudCopy;
      try {
        const answer = await send({
          method: "PATCH",
          path: sandboxPath(copy),
          query: { projectId },
          body: {
            tags: copyTags(copy, choices, network ?? chosenNetwork(copy)),
            ...(network === undefined ? {} : { networkPolicy: networkPolicy(network) }),
            ...(keep === undefined ? {} : retention(keep)),
          },
        });
        tuned = await changed(copy, answer);
      } catch (error) {
        const settled = isRefusal(error) || error instanceof CloudTrouble;
        if (narrows && runs && !settled) await confineRun(copy.session, network);
        throw error;
      }
      if (!isWithin(tuned.network, network ?? copy.network)) {
        return giveUp(wider, "stopped", () => stopNow(tuned.session));
      }
      if (network !== undefined && (tuned.state === "on" || tuned.state === "waking")) {
        await confineRun(tuned.session, network);
      }
      return tuned;
    },
    async resize(ref: CopyRef, size: CopySize): Promise<CloudCopy> {
      return changed(
        ref,
        await send({
          method: "PATCH",
          path: sandboxPath(ref),
          query: { projectId },
          body: { resources: resources(size) },
        }),
      );
    },
    async noteUnpushed(copy: CloudCopy, unpushed: string): Promise<void> {
      await send({
        method: "PATCH",
        path: sandboxPath(copy),
        query: { projectId },
        body: { tags: copyTags(copy, { ...copy, unpushed }, chosenNetwork(copy)) },
      });
    },
    remove: (ref: CopyRef, madeAt: number | null): Promise<void> => drop(ref, madeAt, send),
    async savedUntil(saved: string): Promise<number | null> {
      if (!saves.has(saved)) throw new Error("Those aren't files of a copy Satellite read.");
      const { snapshot } = parsed(
        savedAnswer,
        await send({ method: "GET", path: `${sandboxes}/snapshots/${saved}` }),
      );
      if (snapshot.status === "deleted") {
        throw new CloudRefusal(goneStatus, "That copy's saved files are gone.");
      }
      if (snapshot.status !== "created") throw new Error("That copy's saved files are gone.");
      return snapshot.expiresAt ?? null;
    },
    async run(session: string): Promise<CopyRun> {
      return runFrom(await send({ method: "GET", path: runPath(session) }));
    },
    stop,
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
