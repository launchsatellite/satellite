import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { nestedIn } from "./worktree-nesting.ts";

const root = resolve("/code");
const main = { key: "main" as const, path: join(root, "app") };
const own = { key: "own", path: join(root, "home", "worktrees", "app", "login") };

function at(key: string, ...segments: string[]) {
  return { key, path: join(root, ...segments) };
}

test("nests a worktree under the workspace whose folder holds it", () => {
  const nested = nestedIn(
    [main, own],
    [
      at("a", "app", ".claude", "worktrees", "a"),
      at("b", "home", "worktrees", "app", "login", ".claude", "worktrees", "b"),
    ],
  );
  expect([...nested]).toEqual([
    ["a", "main"],
    ["b", "own"],
  ]);
});

test("leaves a worktree beside the repository, or with a name that only starts the same, on its own", () => {
  expect(nestedIn([main], [at("a", "app-two"), at("b", "other", "app")]).size).toBe(0);
});

test("keeps one level when worktrees hold each other, in any order", () => {
  const outer = at("outer", "app", ".claude", "worktrees", "outer");
  const inner = at("inner", "app", ".claude", "worktrees", "outer", ".claude", "worktrees", "in");
  const nested = nestedIn([main], [inner, outer]);
  expect(nested.get("outer")).toBe("main");
  expect(nested.get("inner")).toBe("main");
});

test("nests inside a worktree made beside the repository, which stays on its own", () => {
  const beside = at("beside", "app-two");
  const inner = at("inner", "app-two", ".claude", "worktrees", "in");
  expect([...nestedIn([main], [inner, beside])]).toEqual([["inner", "beside"]]);
});

test("picks the nearest folder when the Satellite home sits inside the repository", () => {
  const within = { key: "own", path: join(main.path, "home", "worktrees", "app", "login") };
  const inner = { key: "inner", path: join(within.path, ".claude", "worktrees", "in") };
  expect(nestedIn([main, within], [inner]).get("inner")).toBe("own");
});
