import { describe, expect, it } from "vitest";
import type { WorkspaceView } from "../../shared/bridge-contract.ts";
import { plateRows } from "./plate-rows.ts";

function row(key: string, { merged = false, current = false } = {}) {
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
  return { workspace, merged, current };
}

describe("plateRows", () => {
  const rows = [
    row("main"),
    row("login-fix"),
    row("docs-pass", { merged: true }),
    row("search-bar", { current: true }),
  ];
  const keys = (list: readonly { workspace: WorkspaceView }[]) =>
    list.map(({ workspace }) => workspace.key);

  it("keeps every workspace but main under the project, in its order, merged ones folded", () => {
    const { shown, merged, hidden } = plateRows(rows, (each) => each.merged, true);
    expect(keys(shown)).toEqual(["login-fix", "search-bar"]);
    expect(keys(merged)).toEqual(["docs-pass"]);
    expect(hidden).toEqual([]);
  });

  it("names every workspace a folded project hides, so its state is never lost", () => {
    const { shown, merged, hidden } = plateRows(rows, (each) => each.merged, false);
    expect(keys(shown)).toEqual(["search-bar"]);
    expect(merged).toEqual([]);
    expect(keys(hidden)).toEqual(["login-fix", "docs-pass"]);
  });
});
