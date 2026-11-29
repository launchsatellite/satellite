import { describe, expect, it } from "vitest";
import { isUnopened, markOpened, type OpenedFiles } from "./opened-files.ts";

const none: OpenedFiles = new Map();
const first = { path: "src/app.ts", stamp: "new:1", stamped: true };
const edited = { ...first, stamp: "new:2" };
const unread = { ...first, stamp: "new:late:1", stamped: false };

describe("opened files", () => {
  it("brings a dot back when a file changes, unless its diff was seen and stayed in front", () => {
    expect(isUnopened(none, "here", first, false)).toBe(true);
    const opened = markOpened(none, "here", first);
    expect(isUnopened(opened, "here", first, false)).toBe(false);
    expect(isUnopened(opened, "here", edited, true)).toBe(false);
    expect(isUnopened(opened, "here", edited, false)).toBe(true);
  });

  it("keeps one view's or workspace's opened files out of another's", () => {
    const opened = markOpened(none, "here/branch", first);
    expect(isUnopened(opened, "here/uncommitted", first, false)).toBe(true);
  });

  it("never takes a stamp that could not be read for an opened file or for a change", () => {
    expect(markOpened(none, "here", unread)).toBe(none);
    const opened = markOpened(none, "here", first);
    expect(isUnopened(opened, "here", unread, false)).toBe(true);
    expect(isUnopened(opened, "here", unread, true)).toBe(true);
    expect(markOpened(opened, "here", unread)).toBe(opened);
    expect(isUnopened(opened, "here", first, false)).toBe(false);
  });
});
