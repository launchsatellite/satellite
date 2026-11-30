import { describe, expect, it } from "vitest";
import { codexArgs } from "./codex-launch.ts";

const own = ["--no-daemon", "-c", 'tui.terminal_title=["thread-name"]'];

describe("codexArgs", () => {
  it("keeps Codex's work in its own process, whatever it starts", () => {
    expect(codexArgs({ kind: "new" })).toEqual(own);
    expect(codexArgs({ kind: "resume" })).toEqual([...own, "resume"]);
  });

  it.each(["resume --last", "--yolo now", "-c model=x", "exec rm -rf"])(
    "passes the request %s as one argument after the end of options",
    (firstMessage) => {
      expect(codexArgs({ kind: "new", firstMessage })).toEqual([...own, "--", firstMessage]);
    },
  );

  it("refuses a request that could be a lone command or holds a NUL", () => {
    expect(() => codexArgs({ kind: "new", firstMessage: "resume" })).toThrow();
    expect(() => codexArgs({ kind: "new", firstMessage: "fix\0 this" })).toThrow();
  });
});
