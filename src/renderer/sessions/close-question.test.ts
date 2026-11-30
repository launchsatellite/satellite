import { describe, expect, it } from "vitest";
import { asksToClose, closeSentence, unknownFacts } from "./close-question.ts";

const quiet = { midTask: false, unseen: false, processes: 0 };

describe("the close question", () => {
  it("closes at once only when nothing would stop but an idle Claude Code", () => {
    expect(asksToClose(quiet)).toBe(false);
    expect(asksToClose({ ...quiet, midTask: true })).toBe(true);
    expect(asksToClose({ ...quiet, unseen: true })).toBe(true);
    expect(asksToClose({ ...quiet, processes: 1 })).toBe(true);
    expect(asksToClose({ ...quiet, processes: null })).toBe(true);
    expect(asksToClose(unknownFacts)).toBe(true);
  });

  it("names everything that stops", () => {
    expect(closeSentence({ ...quiet, midTask: true, processes: 1 }, "claude", "Claude Code")).toBe(
      "Claude Code is mid-task. Closing stops it and 1 process it started.",
    );
    expect(closeSentence({ ...quiet, processes: 2 }, "claude", "Claude Code")).toBe(
      "Closing stops Claude Code and 2 processes it started.",
    );
    expect(closeSentence(unknownFacts, "claude", "Claude Code")).toBe(
      "Satellite can't see whether Claude Code is mid-task. Closing stops it and anything it started, which Satellite couldn't check.",
    );
  });

  it("says it can't see whether a custom agent is mid-task, by its own name", () => {
    expect(closeSentence({ ...quiet, unseen: true }, "custom", "Mine")).toBe(
      "Satellite can't see whether Mine is mid-task. Closing stops it.",
    );
  });

  it("never says Claude Code stops when a terminal closes", () => {
    expect(closeSentence({ ...quiet, processes: 1 }, "shell", "Terminal")).toBe(
      "Closing stops the terminal and 1 process it started.",
    );
    expect(closeSentence(unknownFacts, "shell", "Terminal")).toBe(
      "Closing stops the terminal and anything it started, which Satellite couldn't check.",
    );
  });
});
