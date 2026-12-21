import { describe, expect, it, vi } from "vitest";
import { createCopyAsks } from "./copy-asks.ts";

const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";

describe("createCopyAsks", () => {
  it("sends nothing to a copy that isn't on", async () => {
    const ask = vi.fn();
    const asks = createCopyAsks({ running: () => null }, { ask });
    const refused = { ok: false, error: { code: "refused", message: "That copy isn't on." } };
    expect(await asks.processes({ copy: id })).toEqual(refused);
    expect(await asks.stopProcess({ copy: id, pid: 7, started: 1 })).toEqual(refused);
    expect(ask).not.toHaveBeenCalled();
  });
});
