import { describe, expect, it } from "vitest";
import { isUnopened, markOpened, type OpenedFiles } from "./opened-files.ts";

const none: OpenedFiles = new Map();
const first = { path: "src/app.ts", stamp: "new:1", stamped: true, added: 1 };
const edited = { ...first, stamp: "new:2" };
const unread = { ...first, stamp: "new:late:1", stamped: false };

describe("opened files", () => {
  it("brings a dot back when a file changes, unless its diff was seen and stayed in front", () => {
    expect(isUnopened(none, "here", first, false)).toBe(true);
    const opened = markOpened(none, "here", first, false);
    expect(isUnopened(opened, "here", first, false)).toBe(false);
    expect(isUnopened(opened, "here", edited, true)).toBe(false);
    expect(isUnopened(opened, "here", edited, false)).toBe(true);
  });

  it("keeps one view's or workspace's opened files out of another's", () => {
    const opened = markOpened(none, "here/branch", first, false);
    expect(isUnopened(opened, "here/uncommitted", first, false)).toBe(true);
  });

  it("never takes a stamp that could not be read for an opened file or for a change", () => {
    expect(markOpened(none, "here", unread, false)).toBe(none);
    const opened = markOpened(none, "here", first, false);
    expect(isUnopened(opened, "here", unread, false)).toBe(true);
    expect(isUnopened(opened, "here", unread, true)).toBe(true);
    expect(markOpened(opened, "here", unread, false)).toBe(opened);
    expect(isUnopened(opened, "here", first, false)).toBe(false);
  });

  it("brings the dot back once a file seen as binary has lines, until it is seen again", () => {
    const uncounted = { ...first, added: null };
    const opened = markOpened(none, "here", uncounted, true);
    expect(isUnopened(opened, "here", uncounted, false)).toBe(false);
    expect(isUnopened(opened, "here", first, false)).toBe(true);
    const again = markOpened(opened, "here", first, true);
    expect(isUnopened(again, "here", first, false)).toBe(false);
    const past = markOpened(none, "here", uncounted, false);
    expect(isUnopened(past, "here", first, false)).toBe(false);
  });
});
