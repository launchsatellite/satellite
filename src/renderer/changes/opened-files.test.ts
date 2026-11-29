import { describe, expect, it } from "vitest";
import { isUnopened, markOpened, type OpenedFiles } from "./opened-files.ts";

const none: OpenedFiles = new Map();
const first = {
  path: "src/app.ts",
  stamp: "new:1",
  stamped: true,
  tracked: true,
  added: 1,
  removed: 0,
};
const edited = { ...first, stamp: "new:2" };
const unread = { ...first, stamp: "new:late:1", stamped: false };

describe("opened files", () => {
  it("brings a dot back when a file changes, unless its diff was seen and stayed in front", () => {
    expect(isUnopened(none, "here", first, false)).toBe(true);
    const opened = markOpened(none, "here", first, "text");
    expect(isUnopened(opened, "here", first, false)).toBe(false);
    expect(isUnopened(opened, "here", edited, true)).toBe(false);
    expect(isUnopened(opened, "here", edited, false)).toBe(true);
  });

  it("keeps one view's or workspace's opened files out of another's", () => {
    const opened = markOpened(none, "here/branch", first, "text");
    expect(isUnopened(opened, "here/uncommitted", first, false)).toBe(true);
  });

  it("never takes a stamp that could not be read for an opened file or for a change", () => {
    expect(markOpened(none, "here", unread, "text")).toBe(none);
    const opened = markOpened(none, "here", first, "text");
    expect(isUnopened(opened, "here", unread, false)).toBe(true);
    expect(isUnopened(opened, "here", unread, true)).toBe(true);
    expect(markOpened(opened, "here", unread, "text")).toBe(opened);
    expect(isUnopened(opened, "here", first, false)).toBe(false);
  });

  it("keeps text that was seen over a sentence shown later for the same stamp", () => {
    const uncounted = { ...first, added: null, removed: null };
    const opened = markOpened(none, "here", first, "text");
    const later = markOpened(opened, "here", uncounted, "binary");
    expect(isUnopened(later, "here", first, false)).toBe(false);
    const binary = markOpened(opened, "here", { ...uncounted, stamp: edited.stamp }, "binary");
    expect(isUnopened(binary, "here", edited, false)).toBe(true);
  });

  it("brings the dot back once a file seen as binary has lines, until it is seen again", () => {
    const uncounted = { ...first, added: null, removed: null };
    const opened = markOpened(none, "here", uncounted, "binary");
    expect(isUnopened(opened, "here", uncounted, false)).toBe(false);
    expect(isUnopened(opened, "here", first, false)).toBe(true);
    const again = markOpened(opened, "here", first, "binary");
    expect(isUnopened(again, "here", first, false)).toBe(false);
    const staged = { ...uncounted, tracked: true };
    const untracked = markOpened(none, "here", { ...uncounted, tracked: false }, "binary");
    expect(isUnopened(untracked, "here", staged, false)).toBe(false);
    expect(isUnopened(untracked, "here", first, false)).toBe(false);
    expect(isUnopened(untracked, "here", { ...first, tracked: false }, false)).toBe(true);
  });

  it("keeps the dot of text away when its lines pass the count budget or are staged", () => {
    const uncounted = { ...first, tracked: false, added: null, removed: null };
    const opened = markOpened(none, "here", uncounted, "text");
    expect(isUnopened(opened, "here", first, false)).toBe(false);
  });

  it("brings the dot back once a file seen as a mode change has changed lines", () => {
    const mode = { ...first, added: 0, removed: 0 };
    const opened = markOpened(none, "here", mode, "mode");
    expect(isUnopened(opened, "here", { ...mode }, false)).toBe(false);
    expect(isUnopened(opened, "here", first, false)).toBe(true);
    expect(isUnopened(opened, "here", { ...mode, added: null, removed: null }, false)).toBe(true);
  });

  it("compares a link's lines only while it stays tracked", () => {
    const edited = { ...first, added: 3 };
    const uncounted = { ...first, tracked: false, added: null, removed: null };
    const tracked = markOpened(none, "here", first, "link");
    expect(isUnopened(tracked, "here", first, false)).toBe(false);
    expect(isUnopened(tracked, "here", edited, false)).toBe(true);
    expect(isUnopened(tracked, "here", uncounted, false)).toBe(false);
    const untracked = markOpened(none, "here", uncounted, "link");
    expect(isUnopened(untracked, "here", first, false)).toBe(false);
    const target = markOpened(none, "here", uncounted, "text");
    expect(isUnopened(target, "here", first, false)).toBe(false);
  });
});
