import { describe, expect, it } from "vitest";
import { storyOf } from "./kit-events.ts";

const conversation = "7d1f3a52-58f4-4a39-8f3e-3f0a0a6a9c11";
const folders = [
  { key: "main" as const, path: "/vercel/projects/shop" },
  { key: conversation, path: "/vercel/projects/shop/.claude/worktrees/one" },
];

function story(...events: object[]) {
  const lines = events.map((event, index) =>
    JSON.stringify({ at: index + 1, conversation, event }),
  );
  return storyOf(lines.join("\n"), "main", folders);
}

const edited = {
  name: "PostToolUse",
  agent: "a1",
  place: { path: "/vercel/projects/shop/.claude/worktrees/one/src/app.ts", named: true },
};

describe.skipIf(process.platform === "win32")("what a session's events say", () => {
  it("follows a turn, with the conversation a wake can resume", () => {
    const working = story({ name: "UserPromptSubmit" }, edited);
    expect(working.state.status).toBe("working");
    expect(working.conversation).toBe(conversation);
    expect(working.places).toEqual([
      { workspace: conversation, active: true, at: 2, file: "src/app.ts" },
    ]);
    expect(story({ name: "UserPromptSubmit" }, { name: "Stop" }).state.status).toBe("done");
  });

  it("starts quiet after a restart, whatever was running before it", () => {
    const restarted = story({ name: "UserPromptSubmit" }, edited, { name: "Unreported" });
    expect(restarted.state.status).toBe("idle");
    expect(restarted.places.map(({ active }) => active)).toEqual([false]);
    expect(restarted.conversation).toBe(conversation);
  });

  it("takes an answered, declined or interrupted turn from the keys a terminal heard", () => {
    const asked = [{ name: "UserPromptSubmit" }, { name: "PermissionRequest", agent: "" }];
    const after = (name: string) => story(...asked, { name, since: 2 }).state.status;
    expect([after("AnswerKey"), after("DeclineKey")]).toEqual(["working", "idle"]);
    const interrupted = story({ name: "UserPromptSubmit" }, edited, {
      name: "Interrupted",
      since: 1,
    });
    expect(interrupted.state.status).toBe("idle");
    expect(interrupted.places.map(({ active }) => active)).toEqual([false]);
  });

  it("lets go of a question and every agent once Claude Code reports the interrupt", () => {
    const denied = story(
      ...[{ name: "UserPromptSubmit" }, edited, { name: "PermissionRequest", agent: "" }],
      ...[{ name: "Interrupt" }],
    );
    expect(denied.state).toEqual({ status: "working", askers: [] });
    expect(denied.places.map(({ active }) => active)).toEqual([false]);
  });

  it("keeps a newer question when the key that answered an older one comes late", () => {
    const ask = { name: "PermissionRequest", agent: "" };
    const late = story(
      ...[{ name: "UserPromptSubmit" }, ask, edited, ask],
      ...[{ name: "AnswerKey", since: 2 }],
    );
    expect(late).toMatchObject({ since: 4, state: { status: "needs-you" } });
    const second = story(
      ...[{ name: "UserPromptSubmit" }, ask, ask],
      ...[{ name: "AnswerKey", since: 2 }],
    );
    expect(second).toMatchObject({ since: 3, state: { status: "needs-you" } });
  });

  it("takes the key of a question while a subagent's tools finish beside it", () => {
    const beside = [{ name: "UserPromptSubmit" }, { name: "PermissionRequest", agent: "" }, edited];
    expect(story(...beside)).toMatchObject({ since: 2, state: { status: "needs-you" } });
    expect(story(...beside, { name: "AnswerKey", since: 2 }).state.status).toBe("working");
  });

  it("skips lines it can't read, such as one cut off by a stop", () => {
    const text = `nonsense\n${JSON.stringify({ at: 1, conversation, event: { name: "UserPromptSubmit" } })}\n{"at":2,"ev`;
    expect(storyOf(text, "main", folders).state.status).toBe("working");
  });
});
