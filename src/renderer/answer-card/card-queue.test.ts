import { describe, expect, it } from "vitest";
import type { InboxReason } from "../inbox/inbox.ts";
import { cardTurn, putOffKey } from "./card-queue.ts";

const projectId = "0b9d6c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e";

function asking(tab: string, since: number): InboxReason {
  return {
    kind: "session",
    workspace: { projectId, workspace: tab },
    tab,
    terminalId: `${tab}-terminal`,
    session: tab,
    agent: "Claude Code",
    onlySession: true,
    since,
  };
}

const none = new Set<string>();

describe("cardTurn", () => {
  it("gives the card to the session that has waited longest and counts the rest", () => {
    const turn = cardTurn(
      [asking("beta", 20), asking("alpha", 10), asking("gamma", 30)],
      none,
      none,
    );
    expect(turn?.reason.tab).toBe("alpha");
    expect(turn?.more).toBe(2);
  });

  it("never gives the card to a session on screen or to a pull request", () => {
    const request: InboxReason = {
      kind: "pull-request",
      workspace: { projectId, workspace: "delta" },
      needs: ["checks"],
      since: 1,
    };
    expect(cardTurn([request, asking("alpha", 10)], new Set(["alpha"]), none)).toBeUndefined();
  });

  it("keeps a session put off until it asks again", () => {
    const first = asking("alpha", 10);
    const putOff = new Set([putOffKey({ tab: "alpha", since: 10 })]);
    expect(cardTurn([first], none, putOff)).toBeUndefined();
    expect(cardTurn([asking("alpha", 40)], none, putOff)?.reason.tab).toBe("alpha");
  });
});
