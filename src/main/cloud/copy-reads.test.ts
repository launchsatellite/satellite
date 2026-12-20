import { expect, it, vi } from "vitest";
import type { BridgeOwner } from "../bridge/registry.ts";
import { processesOf, withCopyReads } from "./copy-reads.ts";

it("reads a copy's files in the copy and a project's here", async () => {
  const copy = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
  const inside = "5a7e1117-de0c-4000-8000-000000000000";
  const owner: BridgeOwner = { id: 1, emit: () => undefined, onGone: () => undefined };
  const answers = { changes: { kind: "gone" }, here: { kind: "unreadable" } } as const;
  const never = vi.fn(() => Promise.reject(new Error("not asked")));
  const ask = vi.fn(() => Promise.resolve<unknown>(answers.changes));
  const here = vi.fn(() => Promise.resolve(answers.here));
  const handlers = withCopyReads(
    { isCopy: (id) => id === copy, inside: () => inside, ask },
    {
      ...{ "changes.list": never, "changes.file": never, "files.list": never },
      ...{ "files.find": never, "pullRequest.read": never, "pullRequest.log": never },
      "files.read": here,
    },
  );
  const read = (projectId: string) =>
    handlers["files.read"](
      { workspace: { projectId, workspace: "main" }, path: "README.md", known: null },
      owner,
    );
  expect(await read(copy)).toEqual(answers.changes);
  expect(here).not.toHaveBeenCalled();
  const asked = { workspace: { projectId: inside, workspace: "main" }, path: "README.md" };
  expect(ask).toHaveBeenCalledWith(
    ...[copy, "files.read", { ...asked, known: null }, expect.any(AbortSignal)],
  );
  expect(await read("5d7f3f6e-0f3b-4c41-8f0e-6a1b2c3d4e5f")).toEqual(answers.here);
  expect(ask).toHaveBeenCalledTimes(1);
  ask.mockResolvedValueOnce({ kind: "text", text: 4 });
  await expect(read(copy)).rejects.toThrow();
});

it("lists a copy's processes under the copy that was asked, with no address to open", () => {
  const copy = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
  const workspace = { projectId: "5a7e1117-de0c-4000-8000-000000000000", workspace: "main" };
  const row = {
    ...{ workspace, session: copy, pid: 100, started: 1, command: "npm run dev", cut: false },
    ports: [{ port: 5173, url: "http://127.0.0.1:5173/" }],
  };
  const shown = processesOf(copy, { at: 1, rows: [row], more: [{ workspace, count: 2 }] });
  const here = { projectId: copy, workspace: "main" };
  expect(shown.rows).toMatchObject([{ workspace: here, ports: [{ port: 5173, url: null }] }]);
  expect(shown.more).toEqual([{ workspace: here, count: 2 }]);
});
