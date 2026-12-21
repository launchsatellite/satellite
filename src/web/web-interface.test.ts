import { describe, expect, it } from "vitest";
import { keepInterface, readInterface } from "./web-interface.ts";

const usual = { copy: null, sidebar: true, rail: true };
const holding = (text: string | null) => () => ({ getItem: () => text });

describe("readInterface", () => {
  it("reads back what it kept", () => {
    const held = new Map<string, string>();
    const storage = () => ({
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => held.set(key, value),
    });
    const next = { copy: "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11", sidebar: false, rail: true };
    keepInterface(storage, next);
    expect(readInterface(storage)).toEqual(next);
    expect([...held.keys()]).toEqual(["satellite.web.1"]);
  });

  it("starts as usual with nothing kept, another shape or a browser that keeps nothing", () => {
    for (const text of [
      null,
      "{",
      "[]",
      JSON.stringify({ ...usual, copy: "acme/shop" }),
      JSON.stringify({ ...usual, title: "from a sandbox" }),
    ])
      expect(readInterface(holding(text))).toEqual(usual);
    const closed = () => {
      throw new Error("SecurityError");
    };
    expect(readInterface(closed)).toEqual(usual);
    expect(() => {
      keepInterface(closed, usual);
    }).not.toThrow();
  });
});
