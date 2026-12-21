import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { MessageBoxOptions } from "electron";
import { z } from "zod";
import { agentNames } from "../../shared/agent-names.ts";
import {
  bridgeLimits,
  customAgentId,
  type BridgeRequest,
  type CustomAgent,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers } from "../bridge/registry.ts";
import { findProgram, programProblem, wordThatRunsRequest } from "../platform/saved-program.ts";
import { isFullyQualified } from "../platform/paths.ts";
import { maxArguments } from "../platform/terminal-messages.ts";
import { createJsonWriter, readJsonFile, type JsonReadOutcome } from "../state/json-file.ts";
import { agentQuestion, fitsQuestion, messageWord, type AgentCommands } from "./agent-question.ts";
import { formatCommand, parseCommand } from "./command-line.ts";
import { runsRequest, shortWord } from "./custom-launch.ts";

export interface SavedAgent extends AgentCommands {
  id: CustomAgent["id"];
  name: string;
}
export interface SavedAgents {
  handlers: Pick<BridgeHandlers, "agents.list" | "agents.save" | "agents.remove">;
  get(id: CustomAgent["id"]): Promise<SavedAgent | undefined>;
  flush(): Promise<void>;
}
interface SavedAgentsOptions {
  home: string;
  confirm: (question: MessageBoxOptions) => Promise<boolean>;
}
type Kind = keyof AgentCommands;

const fileVersion = 1;
const controlCharacter = /\p{Cc}/u;
function isPlainName(name: string): boolean {
  return name !== "" && name.trim() === name && visibleText(name) === name;
}

function placeholderFits(kind: Kind, args: readonly string[]): boolean {
  const holding = args.filter((arg) => arg.includes(messageWord));
  return kind === "message"
    ? holding.length === 1 && holding[0] === messageWord
    : holding.length === 0;
}

const words = z
  .array(
    z
      .string()
      .max(bridgeLimits.agentCommandChars)
      .refine((word) => !controlCharacter.test(word)),
  )
  .min(1)
  .max(maxArguments + 1)
  .refine(([program = ""]) => isFullyQualified(program))
  .refine((command) => formatCommand(command).length <= bridgeLimits.agentCommandChars);
const fileSchema = z
  .strictObject({
    version: z.literal(fileVersion),
    agents: z
      .array(
        z.strictObject({
          id: customAgentId,
          name: z.string().max(bridgeLimits.agentNameChars).refine(isPlainName),
          start: words.refine(([, ...args]) => placeholderFits("start", args)),
          message: words.refine(([, ...args]) => placeholderFits("message", args)).nullable(),
          resume: words.refine(([, ...args]) => placeholderFits("resume", args)).nullable(),
        }),
      )
      .max(bridgeLimits.customAgents),
  })
  .refine(({ agents }) => new Set(agents.map(({ id }) => id)).size === agents.length);
const notices: Record<JsonReadOutcome["kind"], string | null> = {
  read: null,
  missing: null,
  "set-aside":
    "Satellite couldn't read your saved agents, so it set that file aside and started with none.",
  "not-moved":
    "Satellite couldn't read your saved agents or move them aside, so it shows none and won't save changes to them for now.",
  "not-read":
    "Satellite couldn't open your saved agents, so it left the file as it is, shows none and won't save changes to them for now.",
  newer:
    "Your agents were saved by a newer Satellite, so this one leaves them untouched and shows none until you open that newer version.",
};
const unwritable = new Set<JsonReadOutcome["kind"]>(["not-moved", "not-read", "newer"]);
const labels: Record<Kind, string> = {
  start: "Start",
  message: "Start with a message",
  resume: "Resume",
};
const reserved = new Set([...Object.values(agentNames), "Terminal"].map(folded));
const notSaved = "Satellite couldn't save your agents. Nothing changed. Try again.";

function folded(name: string): string {
  return name.normalize("NFKC").toLowerCase();
}

function refuse(sentence: string): never {
  throw new BridgeFailure("refused", sentence);
}

function shown(agent: SavedAgent): CustomAgent {
  return {
    id: agent.id,
    name: agent.name,
    start: formatCommand(agent.start),
    message: agent.message === null ? null : formatCommand(agent.message),
    resume: agent.resume === null ? null : formatCommand(agent.resume),
  };
}

function checkedName(raw: string, others: readonly SavedAgent[]): string {
  const name = raw.trim();
  if (!isPlainName(name)) {
    refuse("Give the agent a name with no hidden characters.");
  }
  if (reserved.has(folded(name))) refuse("Satellite already uses that name. Choose another.");
  if (others.some((other) => folded(other.name) === folded(name))) {
    refuse("Another agent already has that name. Choose another.");
  }
  return name;
}

function checkPlaceholder(kind: Kind, args: readonly string[]): void {
  if (placeholderFits(kind, args)) return;
  refuse(
    kind === "message"
      ? `${labels.message} needs ${messageWord} once, as an argument of its own.`
      : `Only ${labels.message} can hold ${messageWord}.`,
  );
}

async function checkedCommand(kind: Kind, text: string): Promise<string[]> {
  if (controlCharacter.test(text)) refuse(`${labels[kind]} has to be one line of plain text.`);
  const parsed = parseCommand(text);
  if (parsed === undefined) refuse(`${labels[kind]} has a quote that isn't closed.`);
  const [program, ...args] = parsed;
  if (program === undefined || program === "") refuse(`${labels[kind]} needs a program.`);
  const problem = programProblem(program);
  if (problem !== undefined) refuse(`${labels[kind]} can't run. ${problem}`);
  checkPlaceholder(kind, args);
  const file = await findProgram(program);
  if (file === undefined) {
    refuse(
      `${labels[kind]} can't run, since Satellite can't find ${shortWord(program)}. Check it, or use its full path.`,
    );
  }
  if (controlCharacter.test(file)) {
    refuse(`${labels[kind]} can't run, since its program's path holds a hidden character.`);
  }
  const foundProblem = programProblem(file);
  if (foundProblem !== undefined) refuse(`${labels[kind]} can't run. ${foundProblem}`);
  const command = [file, ...args];
  if (args.length > maxArguments) {
    refuse(`${labels[kind]} can have ${String(maxArguments)} arguments at most.`);
  }
  const running = kind === "message" ? await wordThatRunsRequest(command, messageWord) : undefined;
  if (running !== undefined) refuse(runsRequest(running));
  if (formatCommand(command).length > bridgeLimits.agentCommandChars) {
    refuse(`${labels[kind]} is too long to show you in full. Make it shorter.`);
  }
  return command;
}

export function createSavedAgents({ home, confirm }: SavedAgentsOptions): SavedAgents {
  const file = join(home, "agents.json");
  const writer = createJsonWriter(file);
  let loading: Promise<JsonReadOutcome["kind"]> | undefined;
  let agents: readonly SavedAgent[] = [];
  let noticeGiven = false;
  let busy = false;

  const load = () => {
    loading ??= readJsonFile(
      file,
      fileSchema,
      { version: fileVersion, agents: [] },
      fileVersion,
    ).then(({ value, outcome }) => {
      agents = value.agents;
      return outcome.kind;
    });
    return loading;
  };

  const change = async <T>(act: () => Promise<T>): Promise<T> => {
    const kind = await load();
    if (unwritable.has(kind)) refuse(notices[kind] ?? notSaved);
    if (busy) refuse("Answer the question about your agent first.");
    busy = true;
    try {
      return await act();
    } finally {
      busy = false;
    }
  };

  const write = async (next: readonly SavedAgent[]) => {
    try {
      await writer.write({ version: fileVersion, agents: next });
    } catch (error) {
      console.error("Satellite could not write agents.json", error);
      throw new BridgeFailure("failed", notSaved);
    }
    agents = next;
  };

  const save = async ({ id, name, start, message, resume }: BridgeRequest<"agents.save">) => {
    if (id !== null && !agents.some((agent) => agent.id === id)) {
      throw new BridgeFailure("not-found", "That agent is no longer saved. Add it again.");
    }
    if (id === null && agents.length >= bridgeLimits.customAgents) {
      throw new BridgeFailure(
        "limit",
        `Satellite keeps ${String(bridgeLimits.customAgents)} agents at most. Remove one first.`,
      );
    }
    const next: SavedAgent = {
      id: id ?? `custom:${randomUUID()}`,
      name: checkedName(
        name,
        agents.filter((agent) => agent.id !== id),
      ),
      start: await checkedCommand("start", start),
      message: message === null ? null : await checkedCommand("message", message),
      resume: resume === null ? null : await checkedCommand("resume", resume),
    };
    if (!fitsQuestion(next)) {
      refuse(
        "These commands are too long to show you in full, and characters beyond plain ASCII take more room. Make them shorter.",
      );
    }
    if (!(await confirm(agentQuestion(next.name, next)))) return false;
    await write(
      id === null ? [...agents, next] : agents.map((agent) => (agent.id === id ? next : agent)),
    );
    return true;
  };

  return {
    handlers: {
      "agents.list": async () => {
        const kind = await load();
        const notice = noticeGiven ? null : notices[kind];
        noticeGiven = true;
        return { agents: agents.map(shown), notice };
      },
      "agents.save": (request) =>
        change(async () => {
          const saved = await save(request);
          return { agents: agents.map(shown), saved };
        }),
      "agents.remove": ({ id }) =>
        change(async () => {
          await write(agents.filter((agent) => agent.id !== id));
          return { agents: agents.map(shown) };
        }),
    },
    async get(id) {
      await load();
      return agents.find((agent) => agent.id === id);
    },
    flush: () => writer.flush(),
  };
}
