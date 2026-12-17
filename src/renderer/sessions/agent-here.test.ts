import { describe, expect, it } from "vitest";
import { ageWords, agentHere } from "./agent-here.ts";

const projectId = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const other = "1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const auth = "2a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const lead = { terminalId: "t1", workspace: { projectId, workspace: "main" } };
const second = { terminalId: "t2", workspace: { projectId, workspace: "main" } };
const stranger = { terminalId: "t3", workspace: { projectId: other, workspace: "main" } };
const ref = { projectId, workspace: auth };

describe("agentHere", () => {
  it("picks a working agent before a finished one, then the latest", () => {
    const work = new Map([
      ["t1", [{ workspace: auth, active: false, at: 9, file: "a.ts" }]],
      ["t2", [{ workspace: auth, active: true, at: 2, file: null }]],
    ]);
    expect(agentHere([lead, second], work, ref)).toEqual({
      tab: second,
      active: true,
      at: 2,
      file: null,
    });
    work.set("t2", [{ workspace: auth, active: false, at: 2, file: null }]);
    expect(agentHere([lead, second], work, ref)?.tab).toBe(lead);
  });

  it("finds nobody from another project, another workspace or a closed tab", () => {
    const work = new Map([
      ["t3", [{ workspace: auth, active: true, at: 1, file: null }]],
      ["t1", [{ workspace: "main", active: true, at: 1, file: null }]],
      ["gone", [{ workspace: auth, active: true, at: 1, file: null }]],
    ]);
    expect(agentHere([lead, stranger], work, ref)).toBeUndefined();
  });
});

describe("ageWords", () => {
  it("says the age in the largest whole unit", () => {
    expect(ageWords(0)).toBe("1 second");
    expect(ageWords(8_500)).toBe("8 seconds");
    expect(ageWords(60_000)).toBe("1 minute");
    expect(ageWords(7_200_000)).toBe("2 hours");
    expect(ageWords(3 * 86_400_000)).toBe("3 days");
  });
});
