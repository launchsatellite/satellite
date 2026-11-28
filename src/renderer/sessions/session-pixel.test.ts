import { describe, expect, it } from "vitest";
import { mostUrgent, mostUrgentPixel, pixelOf, shownStatus } from "./session-pixel.ts";

describe("session pixel", () => {
  it("draws each status as its pixel", () => {
    expect(pixelOf("idle")).toBe("idle");
    expect(pixelOf("working")).toBe("working");
    expect(pixelOf("needs-you")).toBe("needs-you");
    expect(pixelOf("done")).toBe("done");
    expect(pixelOf("stopped")).toBe("idle");
  });

  it("shows the most urgent session of a workspace", () => {
    expect(mostUrgent([])).toBe("idle");
    expect(mostUrgent(["stopped", "done"])).toBe("done");
    expect(mostUrgent(["idle", "stopped"])).toBe("idle");
    expect(mostUrgent(["done", "working", "idle"])).toBe("working");
    expect(mostUrgent(["working", "needs-you", "done"])).toBe("needs-you");
  });

  it("ranks nothing blocking below needs you and above working", () => {
    expect(mostUrgentPixel(["working", "ready", "done"])).toBe("ready");
    expect(mostUrgentPixel(["ready", "needs-you"])).toBe("needs-you");
  });

  it("keeps a finished turn done until that very turn is seen", () => {
    const tab = { key: "a", status: "done" as const, since: 20 };
    expect(shownStatus(tab, new Map())).toBe("done");
    expect(shownStatus(tab, new Map([["a", 20]]))).toBe("idle");
    expect(shownStatus(tab, new Map([["a", 10]]))).toBe("done");
    expect(shownStatus(tab, new Map([["b", 20]]))).toBe("done");
    expect(shownStatus({ ...tab, status: "working" }, new Map([["a", 20]]))).toBe("working");
  });
});
