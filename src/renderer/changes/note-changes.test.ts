import { describe, expect, it, vi } from "vitest";
import type { ChangedFile, ChangesList, FileRead } from "../../shared/bridge-contract.ts";
import { changeStamp } from "../../shared/change-stamp.ts";
import { noteChanged, noteVersion } from "./note-changes.ts";

function listOf(...stamps: string[]): ChangesList {
  const files = stamps.map((stamp): ChangedFile => ({
    path: "src/app.ts",
    from: null,
    letter: "M",
    tracked: true,
    kind: "text",
    added: 1,
    removed: 1,
    stamp,
    stamped: true,
  }));
  return {
    branch: "alpha",
    settledHead: null,
    base: "main",
    ahead: null,
    behind: null,
    conflict: null,
    commits: null,
    changes: { kind: "files", files, more: 0, longPaths: 0, untrackedLeftOut: false },
  };
}

const onDisk = { side: "modified", view: "uncommitted", file: "src/app.ts" } as const;
const onBase = { ...onDisk, side: "original" } as const;
const seen = { version: "5:1:1", text: "one\ntwo\n" };
const answers = (answer: FileRead | undefined) =>
  vi.fn<(path: string) => Promise<FileRead | undefined>>(() => Promise.resolve(answer));
const text = (value: string): FileRead => ({ kind: "text", text: value, stamp: "s" });

describe("noteVersion", () => {
  it("reads each side's own part of the stamp, the file on disk from Branch in either view", () => {
    const lists = {
      branch: listOf(changeStamp("M", "aaa", "5:1:1")),
      uncommitted: listOf(changeStamp("M", "bbb", "4:0:0")),
    };
    expect(noteVersion(onDisk, lists)).toBe("5:1:1");
    expect(noteVersion(onBase, lists)).toBe("bbb");
  });

  it("claims nothing while a list is unread or leaves files out", () => {
    const cut = listOf();
    if (cut.changes.kind === "files") cut.changes.more = 1;
    expect(noteVersion(onDisk, { branch: undefined, uncommitted: undefined })).toBeUndefined();
    expect(noteVersion(onDisk, { branch: cut, uncommitted: undefined })).toBeUndefined();
  });
});

describe("noteChanged", () => {
  it("never calls a file changed that was only touched, saved the same or committed", async () => {
    const note = { ...onDisk, path: "src/app.ts", seen };
    const lists = { branch: undefined, uncommitted: listOf() };
    const read = answers(text("one\r\ntwo\r\n"));
    expect(await noteChanged(note, "5:1:1", read)).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(await noteChanged(note, "5:2:2", read)).toBe(false);
    expect(await noteChanged(note, noteVersion(onDisk, lists) ?? "", read)).toBe(false);
  });

  it("calls it changed once its text differs or it is gone, and decides nothing on a failed read", async () => {
    const note = { ...onDisk, path: "src/app.ts", seen };
    expect(await noteChanged(note, "6:2:2", answers(text("one\nTWO\n")))).toBe(true);
    expect(await noteChanged(note, "gone", answers({ kind: "gone" }))).toBe(true);
    expect(await noteChanged(note, "6:2:2", answers({ kind: "changing" }))).toBeUndefined();
    expect(await noteChanged(note, "6:2:2", answers(undefined))).toBeUndefined();
  });

  it("tells a commit that moved the base side from one that put the file back", async () => {
    const note = { ...onBase, path: "src/app.ts", seen: { version: "aaa", text: "one\n" } };
    const unlisted = noteVersion(onBase, { branch: undefined, uncommitted: listOf() }) ?? "";
    expect(await noteChanged(note, "bbb", answers(undefined))).toBe(true);
    expect(await noteChanged(note, unlisted, answers(text("one\nmore\n")))).toBe(true);
    expect(await noteChanged(note, unlisted, answers(text("one\n")))).toBe(false);
  });
});
