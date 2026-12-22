import { fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import {
  cleanups,
  electronBinary,
  forceStop,
  isStripped,
  outputDir,
  removeTemp,
  shotName,
  startTimeoutMs,
  startWindow,
  stopApp,
  stopAtExit,
  stopOnSignals,
  withTimeout,
  type AppSession,
  type RunningApp,
} from "../driver.ts";
import { unusedMs } from "../../src/cloud/cloud-copy.ts";
import { readStandInEvents } from "../stand-ins/stand-in-log.ts";
import { heldFile, openSession, standInSandboxesFile } from "../stand-ins/vercel-sandboxes.ts";
import { loadWebScenario, type WebScenario } from "./web-scenario.ts";
import { answerTerminals } from "./web-sockets.ts";

const repoRoot = join(import.meta.dirname, "..", "..");
const markName = /^[a-z][a-z0-9-]{0,40}$/;
const heldNothing = JSON.stringify({ setup: "", variables: [] });
const lead = { program: "claude", agent: "claude", workspace: "main" };
const copiedTexts = z.array(z.string());
const onlyOurs = "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1";

function sandboxesOf({ copies }: WebScenario): object {
  const now = Date.now();
  const sandboxes = copies.map(({ id, repository, agents, settings, status, vcpus, unpushed }) => {
    const name = `satellite-${id}`;
    const tags = {
      ...{ satellite: id === "deck" || id === "base" ? id : "project", settings, unpushed },
      ...(repository === undefined ? {} : { repository }),
      ...(agents === undefined ? {} : { agents }),
    };
    const run = { status, currentSessionId: `ses-${name}`, createdAt: now, statusUpdatedAt: now };
    const snapshotExpiration = settings.includes(" keep ") ? 0 : unusedMs;
    const saved =
      status === "stopped"
        ? { currentSnapshotId: `snap-${name}`, savedFor: snapshotExpiration }
        : {};
    const shape = { region: "iad1", timeout: 900_000, vcpus, networkPolicy: { mode: "deny-all" } };
    return [name, { name, tags, ...run, ...shape, ...saved, snapshotExpiration }] as const;
  });
  return { project: true, grok: false, web: "verify", sandboxes: Object.fromEntries(sandboxes) };
}

function startServer(home: string, log: string, guarded: boolean) {
  const server = fork(
    join(import.meta.dirname, "web-server.ts"),
    [join(repoRoot, "out", "web"), home, String(guarded)],
    {
      env: {
        SystemRoot: process.env["SystemRoot"],
        SATELLITE_VERIFY_LOG: log,
        VERCEL_PROJECT_ID: "prj_verify",
      },
      stdio: ["ignore", 2, 2, "ipc"],
    },
  );
  stopAtExit(server);
  const started = new Promise<string>((resolve, reject) => {
    server.once("message", (port) => {
      resolve(`http://127.0.0.1:${JSON.stringify(port)}/`);
    });
    server.once("error", reject);
    server.once("exit", (code) => {
      reject(new Error(`the web server exited with code ${String(code)}`));
    });
  });
  return { server, address: withTimeout(started, startTimeoutMs, "starting the web server") };
}

function notOnTheWeb(): Promise<never> {
  return Promise.reject(new Error("that step needs the app, and this is a web scenario"));
}

export async function launchWeb(name: string, keep: boolean): Promise<AppSession> {
  stopOnSignals();
  const scenario = await loadWebScenario(name);
  const temp = await realpath(await mkdtemp(join(tmpdir(), "satellite-verify-web-")));
  const home = join(temp, "home");
  const log = join(temp, "stand-ins.jsonl");
  const consoleErrors: string[] = [];
  const running: RunningApp = { output: "" };
  let server: ChildProcess | undefined;
  const close = async () => {
    const exitedOnItsOwn = await stopApp(running);
    if (server !== undefined) await forceStop(server);
    const leftover = await removeTemp(temp, keep);
    cleanups.delete(close);
    return leftover === undefined ? { exitedOnItsOwn } : { exitedOnItsOwn, leftover };
  };
  cleanups.add(close);
  try {
    await mkdir(join(home, "vercel"), { recursive: true });
    await writeFile(
      join(home, "vercel", standInSandboxesFile),
      JSON.stringify(sandboxesOf(scenario)),
    );
    if (scenario.signedIn) await writeFile(join(home, "copy-signed-in"), "");
    for (const { id, status } of scenario.copies) {
      const sandbox = `satellite-${id}`;
      if (status !== "running") continue;
      await writeFile(heldFile(join(home, "vercel"), sandbox), heldNothing);
      openSession(join(home, "vercel"), sandbox, JSON.stringify({ ...lead, id: randomUUID() }));
    }
    const started = startServer(home, log, scenario.guarded);
    server = started.server;
    const address = await started.address;
    const page = await startWindow(
      {
        file: electronBinary(),
        args: [
          join(import.meta.dirname, "web-browser.ts"),
          "--remote-debugging-port=0",
          "--force-device-scale-factor=1",
          `--user-data-dir=${join(temp, "browser")}`,
          `--host-resolver-rules=${onlyOurs}`,
        ],
        cwd: temp,
        origin: "about:blank",
      },
      {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !isStripped(key))),
        SATELLITE_VERIFY_DRIVER_PID: String(process.pid),
        SATELLITE_VERIFY_FOLDER_DIALOG: join(temp, "folder-dialog.txt"),
      },
      running,
      consoleErrors,
    );
    await answerTerminals(page, home, log);
    await page.addInitScript(() => {
      const copied: string[] = [];
      const writeText = (text: string) => {
        copied.push(text);
        return Promise.resolve();
      };
      const readText = () => {
        const held: unknown = Reflect.get(window, "satelliteClipboard");
        return typeof held === "string"
          ? Promise.resolve(held)
          : Promise.reject(new DOMException("Read permission denied.", "NotAllowedError"));
      };
      Object.defineProperty(navigator, "clipboard", { value: { writeText, readText } });
      Object.defineProperty(window, "satelliteCopied", { value: copied });
      Object.defineProperty(window, "satelliteIsDriven", { value: true });
      document.addEventListener("securitypolicyviolation", ({ violatedDirective, blockedURI }) => {
        console.error(`The policy blocked ${blockedURI} under ${violatedDirective}`);
      });
    });
    await page.goto(address);
    await page.getByTestId("app-window").waitFor({ timeout: startTimeoutMs });
    const shots = join(outputDir, `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    return {
      page,
      pid: running.child?.pid,
      ...{ home, repo: temp, userHome: temp, gitEnv: {}, consoleErrors, close },
      folder: () => temp,
      mark: async (mark) => {
        if (!markName.test(mark)) throw new Error("a mark is a short kebab-case name");
        await writeFile(join(home, mark), "");
      },
      standInEvents: () => readStandInEvents(log),
      screenshot: async (shot) => {
        if (!shotName.test(shot)) throw new Error(`screenshot name ${shot} must be kebab-case`);
        const path = join(shots, `${shot}.png`);
        await mkdir(shots, { recursive: true });
        await page.screenshot({ path });
        return path;
      },
      relaunch: async () => {
        await page.reload();
      },
      ...{ answerFolderDialog: notOnTheWeb, answerImageDialog: notOnTheWeb },
      ...{ dropFolder: notOnTheWeb, drag: notOnTheWeb, openedLinks: notOnTheWeb },
      copiedNames: async () =>
        copiedTexts.parse(
          await page.evaluate((): unknown => Reflect.get(window, "satelliteCopied")),
        ),
      ...{ updateLog: notOnTheWeb, answerUpdates: notOnTheWeb },
      ...{ notices: notOnTheWeb, quit: notOnTheWeb },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
