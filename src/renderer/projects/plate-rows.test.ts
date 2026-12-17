import { describe, expect, it } from "vitest";
import type { WorkspaceView } from "../../shared/bridge-contract.ts";
import { placesOfWork, plateRows } from "./plate-rows.ts";

function row(key: string, merged = false) {
  const workspace: WorkspaceView = {
    key,
    name: key === "main" ? null : key,
    branch: key,
    ahead: null,
    behind: null,
    changed: null,
    outside: true,
    inside: null,
    folder: `/repo/${key}`,
  };
  return { workspace, merged };
}

describe("plateRows", () => {
  const rows = [row("main"), row("login-fix"), row("docs-pass", true), row("search-bar")];

  it("keeps every workspace but main under the plate, in its order, merged ones folded", () => {
    const shown = plateRows(rows, ({ merged }) => merged, undefined);
    expect(shown.rows.map(({ workspace }) => workspace.key)).toEqual(["login-fix", "search-bar"]);
    expect(shown.merged.map(({ workspace }) => workspace.key)).toEqual(["docs-pass"]);
  });

  it("keeps a merged workspace in place while it is the one shown", () => {
    const shown = plateRows(rows, ({ merged }) => merged, "docs-pass");
    expect(shown.rows.map(({ workspace }) => workspace.key)).toEqual([
      "login-fix",
      "docs-pass",
      "search-bar",
    ]);
    expect(shown.merged).toEqual([]);
  });
});

describe("placesOfWork", () => {
  it("counts the main sessions and every other workspace", () => {
    expect(placesOfWork(0, 1)).toBe(0);
    expect(placesOfWork(1, 1)).toBe(1);
    expect(placesOfWork(2, 5)).toBe(6);
  });
});
