import { describe, expect, it } from "vitest";
import { formatCommand, parseCommand } from "./command-line.ts";

const shellSyntax = "agent $HOME `id` $(id) ; rm * | x && y > z";

describe("parseCommand", () => {
  it.each([
    ["agent --chat", ["agent", "--chat"]],
    ["  agent   chat  ", ["agent", "chat"]],
    ['"/My Tools/agent" \'two words\' ""', ["/My Tools/agent", "two words", ""]],
    ["agent --name='a b'c", ["agent", "--name=a bc"]],
    [String.raw`C:\Tools\agent.exe \n`, [String.raw`C:\Tools\agent.exe`, String.raw`\n`]],
    [shellSyntax, shellSyntax.split(" ")],
    ["", []],
  ])("splits %s and expands nothing", (text, words) => {
    expect(parseCommand(text)).toEqual(words);
  });

  it("refuses a quote left open", () => {
    expect(parseCommand('agent "chat')).toBeUndefined();
    expect(parseCommand("agent it's")).toBeUndefined();
  });

  it("reads back every command it writes", () => {
    const parts = ["a", " ", '"', "'", "\\", "$", "-", "é"];
    const words = parts.flatMap((one) =>
      parts.flatMap((two) => parts.map((three) => one + two + three)),
    );
    for (const word of ["", ...words]) {
      expect(parseCommand(formatCommand(["agent", word, "last"]))).toEqual(["agent", word, "last"]);
    }
  });
});
