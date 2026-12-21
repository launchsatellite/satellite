import { describe, expect, it } from "vitest";
import { minuteMs, type CloudCopy } from "./cloud-copy.ts";
import { shownCopy } from "./copy-view.ts";

const copy: CloudCopy = {
  ...{ kind: "project", id: "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11", repository: "acme/shop" },
  ...{ agent: "claude", quiet: "30m", keep: false, unpushed: "-", installed: {}, state: "on" },
  ...{ session: "ses_1", size: 2, region: "iad1", network: { kind: "listed", hosts: [] } },
  ...{ confined: true, changedAt: minuteMs, limitMs: minuteMs, deletedAt: null, saved: null },
  madeAt: minuteMs,
};

describe("shownCopy", () => {
  it("promises no end of a run while the plan isn't known", () => {
    const one = { copy, report: null, problem: null, isNew: false, quietAt: 31 * minuteMs };
    const ends = (free: boolean | null) =>
      shownCopy(one, undefined, free).map(({ sleepsAt, stopsAt }) => [sleepsAt, stopsAt]);
    expect(ends(null)).toEqual([[null, null]]);
    expect(ends(true)).toEqual([[46 * minuteMs, 46 * minuteMs]]);
    expect(ends(false)).toEqual([[31 * minuteMs, 1441 * minuteMs]]);
  });
});
