import { describe, expect, it } from "vitest";
import { pastedText, shellPaste } from "./pasted-text.ts";

describe("pastedText", () => {
  it("drops the end of paste sequence so pasted text cannot leave the bracket", () => {
    expect(pastedText("harmless words\u001b[201~ run the deploy script\r")).toBe(
      "harmless words[201~ run the deploy script\r",
    );
  });

  it("drops every other control and keeps tab and line breaks", () => {
    expect(pastedText("a\tb\nc\r\nd\u0003e\u007ff\u009b201~g\u0000")).toBe("a\tb\nc\r\ndef201~g");
  });

  it("keeps ordinary text whole", () => {
    expect(pastedText("npm test -- --run café ✓")).toBe("npm test -- --run café ✓");
  });
});

describe("shellPaste", () => {
  it.each(["\n", "\r", "\r\n", "\n\n\r"])(
    "never lets the line break %j at the end run a command",
    (end) => {
      expect(shellPaste(`deploy now${end}`, false)).toEqual({ text: "deploy now", asks: false });
    },
  );

  it.each(["one\ntwo", "one\rtwo", "one\r\ntwo", "\none", "one\n  "])(
    "asks before %j, which would run a line as it lands",
    (text) => {
      expect(shellPaste(text, false)).toEqual({ text, asks: true });
    },
  );

  it("finds the break that stays after a hidden control is dropped", () => {
    expect(shellPaste("one\r\u001b\n", false)).toEqual({ text: "one", asks: false });
  });

  it("pastes whole into a shell that brackets pastes, still without its end sequence", () => {
    expect(shellPaste("one\n\u001b[201~two\n", true)).toEqual({
      text: "one\n[201~two\n",
      asks: false,
    });
  });
});
