import { describe, expect, it } from "vitest";
import { roomAbove } from "./soft-keyboard.ts";

describe("roomAbove", () => {
  it("finds a keyboard, and takes a browser's bar or a zoomed page for none", () => {
    expect(roomAbove(844, { height: 844, scale: 1, pageTop: 0 })).toBeNull();
    expect(roomAbove(844, { height: 760, scale: 1, pageTop: 0 })).toBeNull();
    expect(roomAbove(844, { height: 422, scale: 2, pageTop: 60 })).toBeNull();
    expect(roomAbove(844, { height: 508.4, scale: 1, pageTop: 12.2 })).toEqual({
      top: 12,
      height: 508,
    });
    expect(roomAbove(844, { height: 254, scale: 2, pageTop: 300 })).toEqual({
      top: 300,
      height: 254,
    });
  });
});
