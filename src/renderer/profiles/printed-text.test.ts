import { describe, expect, it } from "vitest";
import { printedIn } from "./printed-text.ts";

function screenOf(rows: readonly (readonly [string, boolean])[]) {
  return {
    length: rows.length,
    getLine: (row: number) => {
      const found = rows[row];
      return found === undefined
        ? undefined
        : { isWrapped: found[1], translateToString: () => found[0] };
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
});
