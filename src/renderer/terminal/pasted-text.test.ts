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
      expect(shellPaste(`deploy now${end}`)).toEqual({ text: "deploy now", asks: false });
    },
  );

  it.each(["one\ntwo", "one\rtwo", "one\r\ntwo", "\none", "one\n  "])(
    "asks before %j, which could run a line as it lands",
    (text) => {
      expect(shellPaste(text)).toEqual({ text, asks: true });
    },
  );

  it.each(["", "\n"])(
    "asks before a Tab, whose completion can run a substitution, with %j after it",
    (end) => {
      expect(shellPaste(`ls $(deploy)\t${end}`)).toEqual({ text: "ls $(deploy)\t", asks: true });
    },
  );

  it.each(["\u00c5", "\u5185", "\u2605", "\u00e9", "\u{1f600}", "\ud800"])(
    "asks before %j, whose bytes a shell with no UTF-8 locale can read as keys",
    (character) => {
      const text = `echo $(deploy)${character} done`;
      expect(shellPaste(text)).toEqual({ text, asks: true });
    },
  );

  it("pastes one line of printable ASCII without asking", () => {
    const printable = String.fromCharCode(...Array.from({ length: 95 }, (_, at) => at + 0x20));
    expect(shellPaste(printable)).toEqual({ text: printable, asks: false });
  });

  it("finds the break that stays after a hidden control is dropped", () => {
    expect(shellPaste("one\r\u001b\n")).toEqual({ text: "one", asks: false });
  });
});
