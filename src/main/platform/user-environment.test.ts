import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEnvironmentBlock, withPathEntries } from "./user-environment.ts";

const marker = "__SATELLITE_ENV__";

describe("parseEnvironmentBlock", () => {
  it("reads the block between markers when the shell prints noise around it", () => {
    const output = `Welcome back!\nnvm loaded\n${marker}PATH=/opt/tools/bin:/usr/bin\0LANG=en_US.UTF-8\0${marker}bye\n`;
    expect(parseEnvironmentBlock(output)).toEqual({
      PATH: "/opt/tools/bin:/usr/bin",
      LANG: "en_US.UTF-8",
    });
  });

  it("keeps values that contain newlines and equals signs", () => {
    const output = `${marker}PROMPT_NOTE=line one\nline two\0OPTIONS=a=1,b=2\0${marker}`;
    expect(parseEnvironmentBlock(output)).toEqual({
      PROMPT_NOTE: "line one\nline two",
      OPTIONS: "a=1,b=2",
    });
  });

  it("returns undefined when a marker is missing", () => {
    expect(parseEnvironmentBlock("PATH=/usr/bin\0")).toBeUndefined();
    expect(parseEnvironmentBlock(`${marker}PATH=/usr/bin\0`)).toBeUndefined();
  });

  it("drops PWD, OLDPWD, SHLVL and _", () => {
    const output = `${marker}PWD=/opt/work\0OLDPWD=/opt\0SHLVL=2\0_=/usr/bin/env\0HOME=/home/<name>\0${marker}`;
    expect(parseEnvironmentBlock(output)).toEqual({ HOME: "/home/<name>" });
  });
});

describe("withPathEntries", () => {
  it("adds only the folders an install put in the registry, after the ones Satellite started with", () => {
    const env = { Path: "C:\\Windows;C:\\Tools", LANG: "en" };
    expect(withPathEntries(env, "c:\\windows;;C:\\Users\\<name>\\.local\\bin")).toEqual({
      Path: "C:\\Windows;C:\\Tools;C:\\Users\\<name>\\.local\\bin",
      LANG: "en",
    });
  });
});

describe("userEnvironment", () => {
  const start = async (profile: string) => {
    const folder = await mkdtemp(join(tmpdir(), "satellite-shell-"));
    const shell = join(folder, "shell");
    const write = (text: string) =>
      writeFile(shell, `#!/bin/sh\necho read >> "${folder}/reads"\n${text}\neval "$4"\n`);
    await write(profile);
    await chmod(shell, 0o755);
    vi.stubEnv("SHELL", shell);
    vi.resetModules();
    const { freshUserEnvironment, userEnvironment } = await import("./user-environment.ts");
    const reads = async () =>
      (await readFile(join(folder, "reads"), "utf8")).split("\n").length - 1;
    return { freshUserEnvironment, userEnvironment, reads, write };
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.skipIf(process.platform === "win32")(
    "finds a folder added to PATH after launch with one shared read, and keeps the last good one when a read fails",
    async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { freshUserEnvironment, userEnvironment, reads, write } =
        await start("PATH=/one:$PATH");
      expect((await userEnvironment())["PATH"]).toMatch(/^\/one:/);
      await write("PATH=/two:$PATH");
      expect((await userEnvironment())["PATH"]).toMatch(/^\/one:/);
      const fresh = await Promise.all([freshUserEnvironment(), freshUserEnvironment()]);
      expect(fresh.map((env) => env["PATH"]?.split(":")[0])).toEqual(["/two", "/two"]);
      expect(await reads()).toBe(2);
      await write("exit 1");
      expect((await freshUserEnvironment())["PATH"]).toMatch(/^\/two:/);
      expect(logged).toHaveBeenCalledTimes(1);
      logged.mockRestore();
    },
  );

  it.skipIf(process.platform === "win32")(
    "stops waiting for a slow profile after 5 seconds and uses it once it ends, with no second read",
    async () => {
      const { freshUserEnvironment, userEnvironment, reads } = await start(
        "sleep 6; PATH=/slow:$PATH",
      );
      expect((await userEnvironment())["PATH"]).not.toMatch(/^\/slow:/);
      expect((await freshUserEnvironment())["PATH"]).toMatch(/^\/slow:/);
      expect((await userEnvironment())["PATH"]).toMatch(/^\/slow:/);
      expect(await reads()).toBe(1);
    },
  );

  it.skipIf(process.platform !== "win32")("reads the registry's Path on Windows", async () => {
    vi.stubEnv("Path", "C:\\Satellite");
    vi.resetModules();
    const { freshUserEnvironment } = await import("./user-environment.ts");
    const { Path = "", PATH = Path } = await freshUserEnvironment();
    expect(PATH.toLowerCase()).toMatch(/^c:\\satellite;.*\\system32/u);
  });
});
