import { expect, it } from "vitest";
import type { ChangesList } from "../../shared/bridge-contract.ts";
import { sinceFirstRead } from "./use-changes.ts";

const list: ChangesList = {
  branch: "topic",
  head: "a".repeat(40),
  readAt: 10,
  base: null,
  ahead: 1,
  behind: 0,
  conflict: null,
  commits: null,
  changes: { kind: "files", files: [], more: 0, longPaths: 0, untrackedLeftOut: false },
};

it("dates a list by its first read until its head or files change", () => {
  const next = { ...list, readAt: 130 };
  expect(sinceFirstRead(undefined, next)).toEqual(next);
  expect(sinceFirstRead(list, { ...next, ahead: 0 })).toEqual({ ...next, ahead: 0, readAt: 10 });
  expect(sinceFirstRead(list, { ...next, head: "b".repeat(40) }).readAt).toBe(130);
  const failed = { ...next, changes: { kind: "unavailable", reason: "failed" } } as const;
  expect(sinceFirstRead(list, failed).readAt).toBe(130);
});
