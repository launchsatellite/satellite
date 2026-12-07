import { describe, expect, it } from "vitest";
import { grokArgs } from "./grok-launch.ts";

describe("grokArgs", () => {
  it("keeps Grok Build's work out of a shared background service", () => {
    expect(grokArgs(undefined)).toEqual(["--no-leader"]);
  });

  it.each(["login --yolo", "--leader now", "agent stdio", "-p hello"])(
    "passes the request %s as one argument after the end of options",
    (firstMessage) => {
      expect(grokArgs(firstMessage)).toEqual(["--no-leader", "--", firstMessage]);
    },
  );

  it("refuses a request that could be a lone command or holds a NUL", () => {
    expect(() => grokArgs("login")).toThrow();
    expect(() => grokArgs("fix\0 this")).toThrow();
  });
});
