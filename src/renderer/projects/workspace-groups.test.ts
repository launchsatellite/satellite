import { expect, test } from "vitest";
import type { WorkspaceView } from "../../shared/bridge-contract.ts";
import { workspaceGroups } from "./workspace-groups.ts";

function workspace(key: string, inside: string | null = null): WorkspaceView {
  return {
    key,
    name: key,
    branch: key,
    ahead: null,
    behind: null,
    changed: null,
    changedLate: false,
    outside: inside !== null,
    inside,
  };
}

function shape(workspaces: readonly WorkspaceView[]) {
  return workspaceGroups(workspaces).map((group) => [
    group.workspace.key,
    ...group.nested.map(({ key }) => key),
  ]);
}

test("puts each worktree under its workspace and keeps the order", () => {
  const listed = [
    workspace("main"),
    workspace("a", "main"),
    workspace("login"),
    workspace("b", "login"),
    workspace("c", "main"),
  ];
  expect(shape(listed)).toEqual([
    ["main", "a", "c"],
    ["login", "b"],
  ]);
});

test("never hides a worktree whose workspace is not listed, is itself nested or is the worktree", () => {
  const listed = [
    workspace("main"),
    workspace("a", "gone"),
    workspace("b", "main"),
    workspace("c", "b"),
    workspace("d", "d"),
  ];
  expect(shape(listed)).toEqual([["main", "b"], ["a"], ["c"], ["d"]]);
});
