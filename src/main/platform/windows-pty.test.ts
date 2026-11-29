import { describe, expect, it } from "vitest";
import { windowsPty } from "./windows-pty.ts";

describe("windowsPty", () => {
  it("names ConPTY and the Windows build, and nothing elsewhere", () => {
    expect(windowsPty("win32", "10.0.22631")).toEqual({ backend: "conpty", buildNumber: 22631 });
    expect(windowsPty("win32", "10.0")).toBeNull();
    expect(windowsPty("darwin", "25.5.0")).toBeNull();
  });
});
