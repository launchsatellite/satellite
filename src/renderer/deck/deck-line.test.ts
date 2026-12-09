import { describe, expect, it } from "vitest";
import { plateLine } from "./deck-line.ts";

describe("plateLine", () => {
  it("invites you in while no session is open", () => {
    expect(plateLine([])).toEqual({ text: "Ask anything, try an idea", needs: false });
  });

  it("names the session that needs you before a working one", () => {
    expect(
      plateLine([
        { name: "Plan the week", status: "working" },
        { name: "Deploys extension", status: "needs-you" },
      ]),
    ).toEqual({ text: "Deploys extension needs you", needs: true });
  });

  it("otherwise names the busiest session, the first of a tie", () => {
    const line = (statuses: Parameters<typeof plateLine>[0]) => plateLine(statuses).text;
    expect(
      line([
        { name: "Idle one", status: "idle" },
        { name: "Done one", status: "done" },
        { name: "First working", status: "working" },
        { name: "Second working", status: "working" },
      ]),
    ).toBe("First working");
    expect(
      line([
        { name: "Shell", status: "running" },
        { name: "Done one", status: "done" },
      ]),
    ).toBe("Done one");
    expect(
      line([
        { name: "Stopped one", status: "stopped" },
        { name: "Shell", status: "running" },
      ]),
    ).toBe("Shell");
  });
});
