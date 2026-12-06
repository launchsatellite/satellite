import type { MessageBoxOptions } from "electron";
import { codePoint, visibleText } from "../../shared/visible-text.ts";

export interface AgentCommands {
  start: string[];
  message: string[] | null;
  resume: string[] | null;
}

export const saveButton = 0;
export const messageWord = "{message}";

const shownChars = 1500;
const titles = {
  start: "Start",
  message: "Start with a message",
  resume: "Resume",
};

export function plainText(text: string): string {
  return visibleText(text)
    .replace(/[^ -~]/gu, codePoint)
    .replace(/^ +| {2,}| +$/g, (spaces) => codePoint(" ").repeat(spaces.length));
}

export function shownWord(word: string): string {
  return `"${plainText(word).replace(/["\\]/g, "\\$&")}"`;
}

function shownCommand(title: string, [program = "", ...args]: readonly string[]): string {
  const shown = args.length === 0 ? "No arguments" : args.map(shownWord).join("  ");
  return `${title}\n${shownWord(program)}\n${shown}`;
}

function shownCommands({ start, message, resume }: AgentCommands): string {
  return [
    shownCommand(titles.start, start),
    ...(message === null ? [] : [shownCommand(titles.message, message)]),
    ...(resume === null ? [] : [shownCommand(titles.resume, resume)]),
  ].join("\n\n");
}

export function fitsQuestion(commands: AgentCommands): boolean {
  return shownCommands(commands).length <= shownChars;
}

export function agentQuestion(name: string, commands: AgentCommands): MessageBoxOptions {
  const request =
    commands.message === null
      ? ""
      : ` Your request takes the place of "${messageWord}", and a program that runs text as code would run it.`;
  return {
    type: "warning",
    message: `Let Satellite run ${plainText(name)}?`,
    detail: `${shownCommands(commands)}\n\nIt runs in a workspace's folder and can do anything you can.${request} Save it only if you trust it.`,
    buttons: ["Save agent", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
}
