import { expect, it } from "vitest";
import type { CloudCopyView } from "../../shared/bridge-contract.ts";
import { copyVariables, setupChars } from "../../shared/cloud-choices.ts";
import {
  copyActs,
  copyReadout,
  deletionSentence,
  leftSentence,
  setupProblem,
  variableProblem,
  waitingWords,
} from "./cloud-words.ts";

const asleep: CloudCopyView = {
  id: "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11",
  ...{ repository: "acme/shop", agent: "claude", size: 2, quiet: "30m", state: "asleep" },
  madeAt: 1,
  ...{ working: false, unpushed: "fix/login", since: 0, sleepsAt: null, stopsAt: null },
  ...{
    keep: false,
    network: { kind: "listed", hosts: [] },
    confined: true,
    deletedAt: null,
    setup: null,
  },
  ...{ variables: null, github: null, step: null, problem: null },
  ...{ workspaces: [], agents: [], sessions: [] },
};

it("counts down only the last five minutes before a copy sleeps", () => {
  const minute = 60_000;
  const now = 100 * minute;
  const shown = (left: number) =>
    copyReadout(
      {
        state: "on",
        step: "ready",
        since: now - 72 * minute,
        sleepsAt: now + left,
        deletedAt: null,
      },
      now,
    );
  expect(shown(5 * minute + 1)).toBe("On 1H 12M");
  expect(shown(3 * minute + 1)).toBe("Sleeps in 4M");
  expect(shown(1)).toBe("Sleeps in 1M");
  expect(shown(0)).toBe("Sleeps soon");
});

it("says the Deck's copy holds the only files, and tries again only what was never made", () => {
  const deck = { ...asleep, repository: null } as const;
  expect(leftSentence(asleep)).toContain("fix/login");
  expect(leftSentence(deck)).toContain("saved anywhere else");
  expect(deletionSentence({ ...deck, deletedAt: 1 }, 0)).toContain("saved anywhere else");
  const late = { ...deck, deletedAt: 1 };
  expect(deletionSentence(late, 2)).toContain("may have deleted");
  expect(deletionSentence(late, 2)).toContain("saved anywhere else");
  expect(copyActs(late).map(({ act }) => act)).toContain("wake");
  expect(copyActs({ ...deck, deletedAt: 0 }).map(({ act }) => act)).toEqual(["remove"]);
  const failed = { ...deck, state: "failed" } as const;
  expect(waitingWords({ ...failed, step: "start" }, 0).act).toBe("page");
  expect(waitingWords({ ...failed, step: "failed" }, 0).act).toBe("remove");
  expect(waitingWords({ ...failed, step: "ready" }, 0)).toEqual({
    text: "This copy couldn't start.",
    act: "wake",
  });
  expect(copyActs({ ...failed, step: "failed" }).map(({ act }) => act)).not.toContain("retry");
  expect(waitingWords({ ...deck, state: "making", step: "github" }, 0).act).toBeNull();
});

it("warns in the last week before a copy is deleted, and offers only its removal once Vercel says so", () => {
  const day = 24 * 60 * 60_000;
  const now = 100 * day;
  const shown = (copy: CloudCopyView) => {
    const acts = copyActs(copy).map(({ act }) => act);
    return [copyReadout(copy, now), deletionSentence(copy, now), acts] as const;
  };
  const left = (ms: number) => shown({ ...asleep, deletedAt: now + ms });
  const usual = ["wake", "resize", "remove"];
  expect(left(8 * day)).toEqual(["Asleep", null, usual]);
  const [readout, sentence, acts] = left(7 * day);
  expect([readout, acts]).toEqual(["Deleted in 7D", usual]);
  expect(sentence).toContain("in 7 days");
  expect(sentence).toContain("isn't pushed, in fix/login.");
  expect(left(day)[0]).toBe("Deleted in 1D");
  expect(left(day)[1]).toContain("within a day");
  for (const ms of [0, -day]) {
    const [soon, maybe, still] = left(ms);
    expect([soon, still]).toEqual(["Deleted soon", usual]);
    expect(maybe).toContain("may have deleted");
    expect(maybe).toContain("isn't pushed, in fix/login.");
  }
  for (const state of ["asleep", "failed"] as const) {
    const gone = { ...asleep, state, deletedAt: 0 };
    expect(shown(gone)).toEqual(["Deleted", expect.stringContaining("deleted"), ["remove"]]);
    expect(waitingWords(gone, now).act).toBe("remove");
  }
  const failed = { ...asleep, state: "failed", deletedAt: now - day } as const;
  expect(shown(failed)).toEqual(["Off", null, ["wake", "remove"]]);
  const on = { ...asleep, state: "on", deletedAt: 0 } as const;
  expect(deletionSentence(on, now)).toBeNull();
});

it("refuses a variable the launch needs, and a list too big for one call", () => {
  const full = { name: "A", value: "é".repeat(2000) };
  const many = Array.from({ length: 25 }, (_, at) => ({ ...full, name: `A${String(at)}` }));
  expect(variableProblem({ name: "POSIXLY_CORRECT", value: "1" }, [])).toContain("its own");
  expect(variableProblem({ name: "CERT", value: "x".repeat(2001) }, [])).toContain("2001");
  expect(variableProblem(full, many.slice(0, 10))).toBeNull();
  expect(variableProblem(full, many)).toContain("too much");
  expect(copyVariables.safeParse(many).success).toBe(false);
});

it("refuses a setup command longer than a copy takes instead of cutting it", () => {
  expect(setupProblem("x".repeat(setupChars))).toBeNull();
  expect(setupProblem("x".repeat(setupChars + 1))).toContain("2001 characters");
});
