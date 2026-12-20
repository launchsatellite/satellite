import { expect, it } from "vitest";
import { copyReadout } from "./cloud-words.ts";

it("counts down only the last five minutes before a copy sleeps", () => {
  const minute = 60_000;
  const now = 100 * minute;
  const shown = (left: number) =>
    copyReadout(
      { state: "on", step: "ready", since: now - 72 * minute, sleepsAt: now + left },
      now,
    );
  expect(shown(5 * minute + 1)).toBe("On 1H 12M");
  expect(shown(3 * minute + 1)).toBe("Sleeps in 4M");
  expect(shown(1)).toBe("Sleeps in 1M");
  expect(shown(0)).toBe("Sleeps soon");
});
