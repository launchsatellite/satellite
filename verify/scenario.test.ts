import { readdir } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { loadScenario, scenarioSchema } from "./scenario.ts";
import { loadWebScenario } from "./web/web-scenario.ts";

const base = {
  description: "d",
  repo: [],
  claude: { missing: true },
};

describe("scenarioSchema", () => {
  it("accepts a call entry with json and after and refuses an after that is not kebab case", () => {
    const entry = { call: "pull-request", json: { number: 12 }, after: "opened" };
    expect(scenarioSchema.safeParse({ ...base, gh: [entry] }).success).toBe(true);
    expect(scenarioSchema.safeParse({ ...base, gh: [{ call: "threads" }] }).success).toBe(true);
    for (const after of ["Opened", "9up", "a_b", "../x", "a".repeat(42), ""]) {
      expect(scenarioSchema.safeParse({ ...base, gh: [{ ...entry, after }] }).success, after).toBe(
        false,
      );
    }
  });

  it("accepts a number on a call entry and refuses a number that is not a positive integer", () => {
    const entry = { call: "pull-request", number: 12 };
    expect(scenarioSchema.safeParse({ ...base, gh: [entry] }).success).toBe(true);
    for (const number of [0, -1, 1.5, "12"]) {
      expect(scenarioSchema.safeParse({ ...base, gh: [{ ...entry, number }] }).success).toBe(false);
    }
  });

  it("keeps the exact arguments entry and refuses a call that is not one of the three", () => {
    expect(scenarioSchema.safeParse({ ...base, gh: [{ args: ["--version"] }] }).success).toBe(true);
    expect(scenarioSchema.safeParse({ ...base, gh: [{ call: "merge" }] }).success).toBe(false);
  });
});

describe("loadScenario", () => {
  it("loads every scenario folder", async () => {
    const folders = await readdir(new URL("scenarios/", import.meta.url));
    expect(folders.length).toBeGreaterThan(0);
    for (const name of folders) await expect(loadScenario(name), name).resolves.toBeDefined();
  });
});

describe("loadWebScenario", () => {
  it("loads every web scenario", async () => {
    const files = await readdir(new URL("web/scenarios/", import.meta.url));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      await expect(loadWebScenario(file.replace(".json", "")), file).resolves.toBeDefined();
    }
  });
});
