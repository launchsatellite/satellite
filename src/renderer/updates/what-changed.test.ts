import { describe, expect, it } from "vitest";
import { afterUpdate, releasePage } from "./what-changed.ts";

describe("afterUpdate", () => {
  it("announces a version newer than the one this home last ran, comparing numbers and not text", () => {
    expect(afterUpdate("0.9.0", "0.10.0")).toEqual({ record: true, announce: true });
    expect(afterUpdate("0.9.12", "1.0.0")).toEqual({ record: true, announce: true });
    expect(afterUpdate("0.0.0", "0.10.0")).toEqual({ record: true, announce: true });
  });

  it("announces nothing a second time once the running version is recorded", () => {
    expect(afterUpdate("0.10.0", "0.10.0")).toEqual({ record: false, announce: false });
  });

  it("records a fresh install and a downgrade without announcing either", () => {
    expect(afterUpdate(null, "0.10.0")).toEqual({ record: true, announce: false });
    expect(afterUpdate("0.10.0", "0.9.3")).toEqual({ record: true, announce: false });
    expect(afterUpdate("0.10.0", "0.10.0-beta.1")).toEqual({ record: true, announce: false });
  });

  it("never records a version the state file would refuse", () => {
    expect(afterUpdate("0.9.0", "next")).toEqual({ record: false, announce: false });
  });
});

describe("releasePage", () => {
  it("builds the release address only from a version that is digits and dots", () => {
    expect(releasePage("0.10.0")?.address).toBe(
      "https://github.com/launchsatellite/satellite/releases/tag/v0.10.0",
    );
    expect(releasePage("0.10.0/../../evil")).toBeNull();
    expect(releasePage("1.0.0?x=1#y")).toBeNull();
  });
});
