import { describe, expect, it } from "vitest";
import { matchesShortcut, shortcutLabel, type KeyPress } from "./shortcuts.ts";

const modK = { key: "k" };

function press(overrides: Partial<KeyPress>): KeyPress {
  return {
    key: "k",
    code: "KeyK",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    ...overrides,
  };
}

describe("matchesShortcut", () => {
  it("matches Cmd+K on macOS and not Ctrl+K or Cmd+Shift+K", () => {
    expect(matchesShortcut(press({ metaKey: true }), modK, "mac")).toBe(true);
    expect(matchesShortcut(press({ ctrlKey: true }), modK, "mac")).toBe(false);
    expect(matchesShortcut(press({ key: "K", metaKey: true, shiftKey: true }), modK, "mac")).toBe(
      false,
    );
  });

  it("matches Ctrl+Shift+K on Windows and Linux and leaves plain Ctrl+K to the focused element", () => {
    expect(matchesShortcut(press({ key: "K", ctrlKey: true, shiftKey: true }), modK, "other")).toBe(
      true,
    );
    expect(matchesShortcut(press({ ctrlKey: true }), modK, "other")).toBe(false);
    expect(matchesShortcut(press({ metaKey: true, shiftKey: true }), modK, "other")).toBe(false);
  });

  it("never matches with Alt held, so AltGr on Windows fires nothing", () => {
    expect(
      matchesShortcut(press({ ctrlKey: true, shiftKey: true, altKey: true }), modK, "other"),
    ).toBe(false);
    expect(matchesShortcut(press({ metaKey: true, altKey: true }), modK, "mac")).toBe(false);
  });

  it("falls back to the physical key on a non-Latin layout", () => {
    expect(matchesShortcut(press({ key: "л", code: "KeyK", metaKey: true }), modK, "mac")).toBe(
      true,
    );
    expect(
      matchesShortcut(
        press({ key: "Л", code: "KeyK", ctrlKey: true, shiftKey: true }),
        modK,
        "other",
      ),
    ).toBe(true);
    expect(matchesShortcut(press({ key: "k", code: "KeyL", metaKey: true }), modK, "mac")).toBe(
      true,
    );
  });

  it("never fires while an input method is composing", () => {
    expect(matchesShortcut(press({ metaKey: true, isComposing: true }), modK, "mac")).toBe(false);
    expect(
      matchesShortcut(press({ ctrlKey: true, shiftKey: true, isComposing: true }), modK, "other"),
    ).toBe(false);
  });

  it("matches a shortcut written in uppercase", () => {
    expect(matchesShortcut(press({ metaKey: true }), { key: "K" }, "mac")).toBe(true);
  });
});

describe("a tile shortcut", () => {
  const tile = { key: "2" };

  it("takes the digit key even where Shift or the layout turns it into a sign", () => {
    expect(matchesShortcut(press({ key: "2", code: "Digit2", metaKey: true }), tile, "mac")).toBe(
      true,
    );
    expect(
      matchesShortcut(
        press({ key: "@", code: "Digit2", ctrlKey: true, shiftKey: true }),
        tile,
        "other",
      ),
    ).toBe(true);
    expect(matchesShortcut(press({ key: "é", code: "Digit2", metaKey: true }), tile, "mac")).toBe(
      true,
    );
  });

  it("leaves a 2 typed on another physical key and plain Ctrl+2 to the terminal", () => {
    expect(matchesShortcut(press({ key: "2", code: "KeyW", metaKey: true }), tile, "mac")).toBe(
      false,
    );
    expect(matchesShortcut(press({ key: "2", code: "Digit2", ctrlKey: true }), tile, "other")).toBe(
      false,
    );
  });

  it("labels Enter as a word", () => {
    expect(shortcutLabel({ key: "Enter" }, "mac")).toBe("⌘Enter");
    expect(shortcutLabel({ key: "Enter" }, "other")).toBe("Ctrl+Shift+Enter");
  });
});

describe("a Ctrl alone shortcut", () => {
  const settings = { key: ",", ctrlAlone: true };

  it("takes Ctrl+Comma on Windows and Linux and leaves Ctrl+Shift+Comma alone", () => {
    expect(
      matchesShortcut(press({ key: ",", code: "Comma", ctrlKey: true }), settings, "other"),
    ).toBe(true);
    expect(
      matchesShortcut(
        press({ key: "<", code: "Comma", ctrlKey: true, shiftKey: true }),
        settings,
        "other",
      ),
    ).toBe(false);
  });

  it("stays Cmd+Comma on macOS", () => {
    expect(
      matchesShortcut(press({ key: ",", code: "Comma", metaKey: true }), settings, "mac"),
    ).toBe(true);
    expect(
      matchesShortcut(press({ key: ",", code: "Comma", ctrlKey: true }), settings, "mac"),
    ).toBe(false);
  });

  it("finds the comma's physical key on a non-Latin layout", () => {
    expect(
      matchesShortcut(press({ key: "б", code: "Comma", ctrlKey: true }), settings, "other"),
    ).toBe(true);
  });

  it("leaves the semicolon on the comma's physical key alone on AZERTY", () => {
    expect(
      matchesShortcut(press({ key: ";", code: "Comma", ctrlKey: true }), settings, "other"),
    ).toBe(false);
    expect(
      matchesShortcut(press({ key: ";", code: "Comma", metaKey: true }), settings, "mac"),
    ).toBe(false);
    expect(
      matchesShortcut(press({ key: ",", code: "KeyM", ctrlKey: true }), settings, "other"),
    ).toBe(true);
  });

  it("labels it without Shift", () => {
    expect(shortcutLabel(settings, "other")).toBe("Ctrl+,");
    expect(shortcutLabel(settings, "mac")).toBe("⌘,");
  });
});

describe("the zoom shortcuts", () => {
  const zoomIn = { key: "+", ctrlAlone: true };
  const zoomOut = { key: "-", ctrlAlone: true };
  const actual = { key: "0", ctrlAlone: true };
  const held = { mac: { metaKey: true }, other: { ctrlKey: true } } as const;

  it("zooms in on the key each layout has for it", () => {
    for (const platform of ["mac", "other"] as const) {
      for (const keys of [
        { key: "=", code: "Equal" },
        { key: "+", code: "Equal", shiftKey: true },
        { key: "=", code: "Equal", shiftKey: true },
        { key: "+", code: "BracketRight" },
        { key: "+", code: "Digit1", shiftKey: true },
        { key: "+", code: "NumpadAdd" },
      ]) {
        expect(matchesShortcut(press({ ...held[platform], ...keys }), zoomIn, platform)).toBe(true);
      }
    }
  });

  it("leaves the German = on Shift+0 to the Deck", () => {
    const keys = { key: "=", code: "Digit0", ctrlKey: true, shiftKey: true };
    expect(matchesShortcut(press(keys), zoomIn, "other")).toBe(false);
    expect(matchesShortcut(press(keys), { key: "0" }, "other")).toBe(true);
  });

  it("leaves Ctrl+Shift+-, which a shell reads as undo, to the terminal", () => {
    expect(
      matchesShortcut(
        press({ key: "_", code: "Minus", ctrlKey: true, shiftKey: true }),
        zoomOut,
        "other",
      ),
    ).toBe(false);
    for (const code of ["Minus", "Slash", "NumpadSubtract"]) {
      expect(matchesShortcut(press({ key: "-", code, ctrlKey: true }), zoomOut, "other")).toBe(
        true,
      );
    }
  });

  it("takes both zeros for the actual size and leaves Ctrl+Insert alone", () => {
    for (const code of ["Digit0", "Numpad0"]) {
      expect(matchesShortcut(press({ key: "0", code, ctrlKey: true }), actual, "other")).toBe(true);
    }
    expect(
      matchesShortcut(press({ key: "Insert", code: "Numpad0", ctrlKey: true }), actual, "other"),
    ).toBe(false);
  });

  it("takes nothing with Alt or without its modifier", () => {
    const plus = { key: "+", code: "NumpadAdd" };
    expect(matchesShortcut(press(plus), zoomIn, "other")).toBe(false);
    expect(matchesShortcut(press({ ...plus, ctrlKey: true }), zoomIn, "mac")).toBe(false);
    expect(matchesShortcut(press({ ...plus, ctrlKey: true, altKey: true }), zoomIn, "other")).toBe(
      false,
    );
  });
});

describe("shortcutLabel", () => {
  it("labels shortcuts for each platform", () => {
    expect(shortcutLabel(modK, "mac")).toBe("⌘K");
    expect(shortcutLabel(modK, "other")).toBe("Ctrl+Shift+K");
  });
});
