import type { MessageBoxOptions } from "electron";
import { plainText, shownWord } from "../agents/agent-question.ts";

export interface HelperFacts {
  name: string;
  version: string;
  source: string;
  views: readonly string[];
  command: readonly string[];
  folder: string;
}

const shownChars = 3000;

function shownCommand([program = "", ...args]: readonly string[]): string {
  const shown = args.length === 0 ? "No arguments" : args.map(shownWord).join("  ");
  return `${shownWord(program)}\n${shown}`;
}

export function fitsHelperQuestion(command: readonly string[]): boolean {
  return shownCommand(command).length <= shownChars;
}

export function helperQuestion(facts: HelperFacts): MessageBoxOptions {
  return {
    type: "warning",
    message: `Turn on ${plainText(facts.name)}?`,
    detail: [
      `${plainText(facts.version)} from ${plainText(facts.source)}`,
      `Views ${facts.views.map(plainText).join(", ")}`,
      `Its helper runs this program with these arguments\n${shownCommand(facts.command)}`,
      `In ${plainText(facts.folder)}`,
      "The helper runs with your permissions and can do anything you can. Turn it on only if you trust it.",
    ].join("\n\n"),
    buttons: ["Turn on", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
}
