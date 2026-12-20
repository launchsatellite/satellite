import { describe, expect, it } from "vitest";
import type { PullRequestNeed, SessionStatus, WorkspaceRef } from "../../shared/bridge-contract.ts";
import type { SessionTab } from "../sessions/use-sessions.ts";
import {
  dismissKey,
  doneTargets,
  inboxReasons,
  inboxRows,
  needsSince,
  nextInboxTarget,
  noticeTarget,
  reasonSentence,
  rowName,
  type InboxRow,
} from "./inbox.ts";

const projectId = "6f1c1a52-8a4e-4a3b-9a59-3c8f0f8f6b1d";
const alpha: WorkspaceRef = { projectId, workspace: "alpha" };
const beta: WorkspaceRef = { projectId, workspace: "beta" };
const everywhere = () => true;

function tab(
  workspace: WorkspaceRef,
  number: number,
  status: SessionStatus,
  needsSince: number | null,
): SessionTab {
  return {
    key: `${workspace.workspace}-${String(number)}`,
    program: "claude",
    agent: "claude",
    agentName: "Claude Code",
    terminalId: `terminal-${workspace.workspace}-${String(number)}`,
    number,
    opened: number,
    title: null,
    name: `Session ${String(number)}`,
    workspace,
    resume: false,
    chosen: true,
    status,
    failure: null,
    ending: null,
    hooksOff: false,
    reported: false,
    askedAt: null,
    needsSince,
    since: 0,
    firstMessage: undefined,
    inCopy: false,
    detached: false,
    listed: false,
    over: false,
  };
}

function rowsOf(tabs: readonly SessionTab[], listed: (ref: WorkspaceRef) => boolean = everywhere) {
  return inboxRows(inboxReasons(tabs, []), listed).map((row) => ({
    workspace: row.workspace.workspace,
    since: row.since,
    sessions: row.reasons.flatMap((reason) => (reason.kind === "session" ? [reason.session] : [])),
  }));
}

function rowWith(sessions: readonly string[], onlySession = false): InboxRow {
  return {
    workspace: alpha,
    since: 1,
    reasons: sessions.map((session, at) => ({
      kind: "session",
      workspace: alpha,
      tab: `alpha-${session}`,
      terminalId: `terminal-alpha-${session}`,
      session,
      agent: "Claude Code",
      onlySession,
      since: at + 1,
    })),
  };
}

describe("inbox", () => {
  it("lists each workspace that needs you once, newest first", () => {
    expect(
      rowsOf([
        tab(alpha, 1, "needs-you", 3),
        tab(beta, 1, "needs-you", 2),
        tab(alpha, 2, "needs-you", 1),
      ]),
    ).toEqual([
      { workspace: "beta", since: 2, sessions: ["Session 1"] },
      { workspace: "alpha", since: 1, sessions: ["Session 2", "Session 1"] },
    ]);
  });

  it("orders a workspace by when it started needing you", () => {
    expect(
      rowsOf([
        tab(alpha, 1, "needs-you", 1),
        tab(beta, 1, "needs-you", 2),
        tab(alpha, 2, "needs-you", 3),
      ]).map((row) => row.workspace),
    ).toEqual(["beta", "alpha"]);
    expect(
      rowsOf([tab(alpha, 1, "needs-you", 4), tab(beta, 1, "needs-you", 2)]).map(
        (row) => row.workspace,
      ),
    ).toEqual(["alpha", "beta"]);
  });

  it("leaves out tabs that do not need you and workspaces that are not listed", () => {
    expect(
      rowsOf([
        tab(alpha, 1, "working", null),
        tab(alpha, 2, "done", null),
        tab(alpha, 3, "stopped", null),
        tab(alpha, 4, "needs-you", null),
        tab(beta, 1, "idle", null),
      ]),
    ).toEqual([]);
    expect(
      rowsOf(
        [tab(alpha, 1, "needs-you", 1), tab(beta, 1, "needs-you", 2)],
        (ref) => ref.workspace === "alpha",
      ),
    ).toEqual([{ workspace: "alpha", since: 1, sessions: ["Session 1"] }]);
  });

  it("says which session waits, or how many, short enough for the sidebar", () => {
    expect(reasonSentence(rowWith(["Login"], true))).toBe("Claude Code needs you.");
    expect(reasonSentence(rowWith(["Login\u{202e} bug"]))).toBe("Login[U+202E] bug needs you.");
    expect(reasonSentence(rowWith(["Login", "Tests", "Docs"]))).toBe("3 sessions need you.");
  });

  it("names a session only when its workspace has another, and finds it by its key", () => {
    const reasons = inboxReasons(
      [tab(alpha, 1, "needs-you", 1), tab(beta, 1, "needs-you", 2), tab(beta, 2, "working", null)],
      [],
    );
    expect(
      reasons.flatMap((reason) =>
        reason.kind === "session" ? [{ key: reason.tab, onlySession: reason.onlySession }] : [],
      ),
    ).toEqual([
      { key: "alpha-1", onlySession: true },
      { key: "beta-1", onlySession: false },
    ]);
  });

  it("keeps when a tab started needing you until it stops, then counts afresh", () => {
    let counter = 0;
    const next = () => (counter += 1);
    const asking = needsSince({ status: "working", needsSince: null }, "needs-you", next);
    expect(asking).toBe(1);
    expect(needsSince({ status: "needs-you", needsSince: asking }, "needs-you", next)).toBe(1);
    expect(needsSince({ status: "needs-you", needsSince: asking }, "working", next)).toBeNull();
    expect(needsSince({ status: "working", needsSince: null }, "needs-you", next)).toBe(2);
    expect(needsSince({ status: "idle", needsSince: null }, "done", next)).toBeNull();
    expect(counter).toBe(2);
  });

  it("keeps a dismissed reason hidden only until it needs you anew or its needs change", () => {
    const [asked] = inboxReasons([tab(alpha, 1, "needs-you", 1)], []);
    const [askedAgain] = inboxReasons([tab(alpha, 1, "needs-you", 4)], []);
    const request = (needs: PullRequestNeed[], since: number) =>
      inboxReasons([], [{ workspace: alpha, needs, since, at: 0 }])[0];
    const [checks, review, back] = [
      request(["checks"], 2),
      request(["checks", "review"], 2),
      request(["checks"], 5),
    ];
    if (asked?.kind !== "session" || !askedAgain || !checks || !review || !back) {
      throw new Error("no reasons");
    }
    const keys = [asked, askedAgain, checks, review, back].map(dismissKey);
    expect(new Set(keys).size).toBe(5);
    expect(dismissKey(asked)).toBe(dismissKey({ ...asked, session: "Renamed" }));
  });

  it("opens a clicked notification's workspace only while it still needs you", () => {
    const rows = inboxRows(
      inboxReasons(
        [
          tab(beta, 1, "needs-you", 3),
          tab(alpha, 1, "needs-you", 2),
          tab(alpha, 2, "needs-you", 1),
        ],
        [],
      ),
      ({ workspace }) => workspace !== "gamma",
    );
    expect(noticeTarget(rows, alpha)).toEqual({
      kind: "session",
      workspace: alpha,
      tab: "alpha-2",
      terminalId: "terminal-alpha-2",
      session: "Session 2",
      agent: "Claude Code",
      onlySession: false,
      since: 1,
    });
    expect(noticeTarget(rows, { projectId, workspace: "main" })).toBeUndefined();
    expect(
      noticeTarget(rows, { projectId: "7a2d2b63-9b5f-4b4c-8b6a-4d9f1f9f7c2e", workspace: "alpha" }),
    ).toBeUndefined();
    expect(noticeTarget([], beta)).toBeUndefined();
  });

  it("a pull request that needs you is a row with its sentence", () => {
    const sentence = (needs: readonly ("checks" | "review" | "conflicts")[]) =>
      reasonSentence(
        inboxRows(
          inboxReasons([], [{ workspace: alpha, needs, since: 1, at: 0 }]),
          everywhere,
        )[0] ?? {
          workspace: alpha,
          since: 0,
          reasons: [],
        },
      );
    expect(sentence(["checks"])).toBe("Checks failed on the pull request.");
    expect(sentence(["review"])).toBe("A review asks for changes.");
    expect(sentence(["conflicts"])).toBe("The pull request has conflicts.");
    expect(sentence(["checks", "conflicts"])).toBe("The pull request needs you.");
  });

  it("a workspace with a session and a pull request reason is one row led by its session", () => {
    const rows = inboxRows(
      inboxReasons(
        [tab(alpha, 1, "needs-you", 5)],
        [{ workspace: alpha, needs: ["checks"], since: 2, at: 0 }],
      ),
      everywhere,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.reasons.map(({ kind }) => kind)).toEqual(["session", "pull-request"]);
    expect(rows[0] === undefined ? "" : reasonSentence(rows[0])).toBe("Claude Code needs you.");
  });

  it("lists every workspace with a session asking before the pull requests, each newest first", () => {
    const rows = inboxRows(
      inboxReasons(
        [tab(alpha, 1, "needs-you", 1), tab(beta, 1, "needs-you", 3)],
        [{ workspace: { projectId, workspace: "main" }, needs: ["review"], since: 5, at: 0 }],
      ),
      everywhere,
    );
    expect(rows.map(({ workspace }) => workspace.workspace)).toEqual(["beta", "alpha", "main"]);
  });

  it("the target of a pull request row is its tab", () => {
    const rows = inboxRows(
      inboxReasons([], [{ workspace: alpha, needs: ["review"], since: 1, at: 0 }]),
      everywhere,
    );
    expect(noticeTarget(rows, alpha)).toMatchObject({ kind: "pull-request", workspace: alpha });
  });

  it("a pull request reason leaves when its needs clear", () => {
    expect(inboxReasons([], [{ workspace: alpha, needs: [], since: 1, at: 0 }])).toEqual([]);
  });
});

describe("nextInboxTarget", () => {
  const gamma: WorkspaceRef = { projectId, workspace: "gamma" };
  const rows = inboxRows(
    inboxReasons(
      [tab(alpha, 1, "needs-you", 3), tab(beta, 1, "needs-you", 2)],
      [{ workspace: gamma, needs: ["checks"], since: 1, at: 0 }],
    ),
    everywhere,
  );
  const delta: WorkspaceRef = { projectId, workspace: "delta" };
  const epsilon: WorkspaceRef = { projectId, workspace: "epsilon" };
  const finished = (workspace: WorkspaceRef, number: number, since: number): SessionTab => ({
    ...tab(workspace, number, "done", null),
    since,
  });
  const next = (current: WorkspaceRef | null) => nextInboxTarget(rows, [], current)?.workspace;

  it("goes to the next workspace in the inbox order and wraps", () => {
    expect(rows.map(({ workspace }) => workspace.workspace)).toEqual(["alpha", "beta", "gamma"]);
    expect(next(alpha)).toEqual(beta);
    expect(next(beta)).toEqual(gamma);
    expect(next(gamma)).toEqual(alpha);
  });

  it("starts at the top from a workspace that is not in the inbox, and has nothing when it is empty", () => {
    expect(next(delta)).toEqual(alpha);
    expect(next(null)).toEqual(alpha);
    expect(nextInboxTarget([], [], alpha)).toBeUndefined();
  });

  it("continues after the last inbox row to finished turns not opened yet, oldest first", () => {
    const done = doneTargets(
      [
        finished(epsilon, 1, 9),
        finished(delta, 1, 7),
        finished(delta, 2, 5),
        finished(alpha, 2, 1),
        tab(beta, 2, "working", null),
      ],
      (ref) => ref.workspace !== "beta",
    );
    const after = (current: WorkspaceRef | null) => nextInboxTarget(rows, done, current)?.workspace;
    expect(done.map(({ workspace }) => workspace.workspace)).toEqual(["alpha", "delta", "epsilon"]);
    expect(after(gamma)).toEqual(delta);
    expect(nextInboxTarget(rows, done, gamma)).toMatchObject({ kind: "session", tab: "delta-2" });
    expect(after(delta)).toEqual(epsilon);
    expect(after(epsilon)).toEqual(alpha);
    expect(nextInboxTarget([], done, null)?.workspace).toEqual(alpha);
  });

  it("goes on to the next finished turn once the one it opened was seen, then wraps", () => {
    const left = doneTargets([finished(epsilon, 1, 9)], everywhere);
    expect(nextInboxTarget(rows, left, delta, true)?.workspace).toEqual(epsilon);
    expect(nextInboxTarget(rows, left, delta)?.workspace).toEqual(alpha);
    expect(nextInboxTarget(rows, [], epsilon, true)?.workspace).toEqual(alpha);
    expect(nextInboxTarget([], [], epsilon, true)).toBeUndefined();
  });
});

describe("rowName", () => {
  it("writes out the hidden characters of a workspace label", () => {
    expect(rowName("fix\u202Egnp.exe", "repo", "Claude Code needs you.")).toBe(
      "fix[U+202E]gnp.exe, repo. Claude Code needs you.",
    );
  });

  it("leaves a plain label as it is", () => {
    expect(rowName("alpha", "repo", "Checks failed on the pull request.")).toBe(
      "alpha, repo. Checks failed on the pull request.",
    );
  });
});
