import { customRequestProblem } from "../../shared/custom-request.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { messageWord } from "./agent-question.ts";
import type { SavedAgent } from "./saved-agents.ts";

type CustomStart = { program: string; args: string[] } | { problem: string };

const wordChars = 200;

export function shortWord(word: string): string {
  const shown = Array.from(visibleText(word));
  return shown.length <= wordChars ? shown.join("") : `…${shown.slice(1 - wordChars).join("")}`;
}

export function runsRequest(word: string): string {
  return `Start with a message can't use ${shortWord(word)} there, since it could run your request as code. Name the agent's own program, or put its script's full local path right after Node, Python or the like.`;
}

export function customStart(
  { name, start, message, resume }: SavedAgent,
  resumed: boolean,
  request: string | undefined,
): CustomStart {
  const shown = visibleText(name);
  if (resumed && resume === null) return { problem: `${shown} has no command that resumes.` };
  if (request !== undefined) {
    const problem = customRequestProblem(shown, message !== null, request);
    if (problem !== undefined) return { problem };
  }
  const command = (resumed ? resume : request === undefined ? start : message) ?? start;
  const [program = "", ...args] = command;
  return {
    program,
    args: request === undefined ? args : args.map((arg) => (arg === messageWord ? request : arg)),
  };
}
