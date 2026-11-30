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
    expect(closeSentence({ ...quiet, midTask: true, processes: 1 }, "claude")).toBe(
      "Claude Code is mid-task. Closing stops it and 1 process it started.",
    );
    expect(closeSentence({ ...quiet, processes: 2 }, "claude")).toBe(
      "Closing stops Claude Code and 2 processes it started.",
    );
    expect(closeSentence(unknownFacts, "claude")).toBe(
      "Satellite can't see whether Claude Code is mid-task. Closing stops it and anything it started, which Satellite couldn't check.",
    );
  });

  it("never says Claude Code stops when a terminal closes", () => {
    expect(closeSentence({ ...quiet, processes: 1 }, "shell")).toBe(
      "Closing stops the terminal and 1 process it started.",
    );
    expect(closeSentence(unknownFacts, "shell")).toBe(
      "Closing stops the terminal and anything it started, which Satellite couldn't check.",
    );
  });
});
