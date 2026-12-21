import { describe, expect, it } from "vitest";
import { printedIn } from "./printed-text.ts";

function screenOf(rows: readonly (readonly [string, boolean])[]) {
  return {
    length: rows.length,
    getLine: (row: number) => {
      const found = rows[row];
      return found === undefined
        ? undefined
        : {
            isWrapped: found[1],
            translateToString: (trimRight: boolean) => (trimRight ? found[0].trimEnd() : found[0]),
          };
    },
  };
}

describe("printedIn", () => {
  it("reads the normal screen alone, joining its wrapped rows", () => {
    const normal = screenOf([
      ["! First copy your one-", false],
      ["time code: 4F2A-9C1E", true],
    ]);
    const alternate = screenOf([["! First copy your one-time code: EVIL-0001", false]]);
    const terminal = { buffer: { normal, alternate, active: alternate } };
    expect(printedIn(terminal)).toBe("\n! First copy your one-time code: 4F2A-9C1E");
  });

  it("keeps the space a row ends with when the line wraps on, at 32 and 33 columns", () => {
    const at = (rows: readonly (readonly [string, boolean])[]) => {
      const normal = screenOf(rows);
      return printedIn({ buffer: { normal } });
    };
    const line = "\n! First copy your one-time code: 4F2A-9C1E";
    expect(
      at([
        ["! First copy your one-time code:", false],
        [" 4F2A-9C1E                       ", true],
      ]),
    ).toBe(line);
    expect(
      at([
        ["! First copy your one-time code: ", false],
        ["4F2A-9C1E                        ", true],
      ]),
    ).toBe(line);
  });
});
