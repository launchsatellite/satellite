import { expect, it } from "vitest";
import { copyVariables } from "../../shared/cloud-choices.ts";
import { copyReadout, variableProblem } from "./cloud-words.ts";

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

it("refuses a variable the launch needs, and a list too big for one call", () => {
  const full = { name: "A", value: "é".repeat(2000) };
  const many = Array.from({ length: 25 }, (_, at) => ({ ...full, name: `A${String(at)}` }));
  expect(variableProblem({ name: "POSIXLY_CORRECT", value: "1" }, [])).toContain("its own");
  expect(variableProblem(full, many.slice(0, 10))).toBeNull();
  expect(variableProblem(full, many)).toContain("too much");
  expect(copyVariables.safeParse(many).success).toBe(false);
});
