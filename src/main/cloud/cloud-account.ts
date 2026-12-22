import {
  type CloudAccount,
  type CloudTeam,
  type CloudView,
  type WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { pageSignal } from "../bridge/page-signal.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import type { BridgeHandlers, BridgeOwner } from "../bridge/registry.ts";
import type { NoticeSubject } from "../inbox/notice-text.ts";
import type { Needing } from "../inbox/notices.ts";
import { installCommand } from "../platform/install-commands.ts";
import type { checkVercel } from "../tools/tool-check.ts";
import type { CloudSessions } from "../terminal/terminal-sessions.ts";
import type { Kit } from "../../cloud/kit-upload.ts";
import { processesOf } from "../../cloud/copy-ask.ts";
import { CloudRefusal } from "../../cloud/cloud-client.ts";
import type { CopyReads } from "./copy-reads.ts";
import { createCloudCopies } from "./cloud-copies.ts";
import { cloudProblem, ranOut } from "./cloud-problem.ts";
import { createCloudSetup } from "./cloud-setup.ts";
import type { WebParts } from "./cloud-web.ts";
import type { CloudSettingsFile } from "./cloud-settings.ts";
import { deviceAddress, deviceCode, isSignedIn, readAccount } from "./vercel-account.ts";
import type { Vercel } from "./vercel-command.ts";

type CloudChannel =
  | "cloud.state"
  | "cloud.connect"
  | "cloud.cancel"
  | "cloud.sign-out"
  | "cloud.team"
  | "cloud.base"
  | "cloud.agent"
  | "cloud.processes"
  | "cloud.stop-process"
  | "cloud.deploy"
  | "cloud.repository"
  | "cloud.add"
  | "cloud.add-deck"
  | "cloud.act"
  | "cloud.tune"
  | "cloud.setup"
  | "cloud.variables"
  | "cloud.end";
export interface CloudAccountOptions {
  readonly vercel: Vercel;
  readonly settings: CloudSettingsFile;
  readonly web: WebParts;
  readonly kit: () => Promise<Kit>;
  readonly repositoryOf: (projectId: string) => Promise<string | null>;
  readonly check: typeof checkVercel;
  readonly openAddress: (address: string) => Promise<void>;
  readonly onNeeding: (needing: readonly Needing[]) => void;
  readonly now?: () => number;
}
export interface Cloud {
  readonly handlers: Pick<BridgeHandlers, CloudChannel>;
  readonly sessions: CloudSessions;
  readonly reads: CopyReads;
  readonly inbox: {
    readonly dismiss: (session: string) => boolean;
    readonly subject: (ref: WorkspaceRef) => NoticeSubject | undefined;
  };
  readonly stopAll: () => Promise<void>;
}

const loginMs = 15 * 60_000;
const answerMs = 30_000;
const browserGapMs = 1000;
const readAgainMs = 60_000;
const notConnected = "Connect Vercel and pick a team first.";
const checkable: ReadonlySet<CloudAccount["state"]> = new Set(["connected", "unread", "reading"]);
const unread: ReadonlySet<CloudAccount["state"]> = new Set([
  "missing",
  "too-old",
  "broken",
  "unread",
]);

function usableTeam(account: CloudAccount): Pick<CloudTeam, "id" | "plan"> | null | undefined {
  if (account.state === "unread") return undefined;
  if (account.state !== "connected") return null;
  if (account.team === null) return account.problem === null ? null : undefined;
  const { id, plan, others, more, trusted } = account.team;
  return trusted || others.length + more === 0 ? { id, plan } : null;
}

export function createCloudAccount({
  vercel,
  settings,
  web,
  kit,
  repositoryOf,
  check,
  openAddress,
  onNeeding,
  now = () => performance.now(),
}: CloudAccountOptions): Cloud {
  const watching = new Set<BridgeOwner>();
  const running = new Set<Promise<unknown>>();
  let looks = vercel.wasConnected();
  let account: CloudAccount = looks ? { state: "reading" } : { state: "signed-out", problem: null };
  let task = new AbortController();
  let reading = false;
  let signingOut = false;
  let stopped = false;
  let lastBrowser = Number.NEGATIVE_INFINITY;
  let readAgain: NodeJS.Timeout | undefined;

  const track = async <T>(work: Promise<T>): Promise<T> => {
    running.add(work);
    try {
      return await work;
    } finally {
      running.delete(work);
    }
  };

  const view = (): CloudView => ({ account, ...setup.view(), copies: copies.view() });
  const tell = () => {
    const shownNow = view();
    for (const owner of watching) owner.emit("cloud.changed", shownNow);
    const owner = [...watching].at(-1);
    const needing = owner === undefined ? [] : copies.needing();
    onNeeding(
      needing.flatMap(({ workspace, reason }) =>
        owner === undefined ? [] : [{ workspace, reason, owner }],
      ),
    );
  };
  const setup = createCloudSetup(vercel, web, tell);
  const copies = createCloudCopies(vercel, kit, tell);

  const follow = (team: ReturnType<typeof usableTeam>) => {
    setup.follow(team);
    if (team !== undefined) copies.follow(team);
  };

  const show = (next: CloudAccount) => {
    account = next;
    const team = usableTeam(next);
    if (next.state !== "reading") follow(team);
    clearTimeout(readAgain);
    if (team === undefined) readAgain = setTimeout(() => void refresh(begin()), readAgainMs);
    tell();
  };

  const begin = (): AbortSignal => {
    clearTimeout(readAgain);
    task.abort();
    task = new AbortController();
    reading = false;
    return task.signal;
  };

  const find = async (signal: AbortSignal): Promise<CloudAccount> => {
    const tool = await check();
    if (tool.state === "too-old") return { ...tool, fix: installCommand("vercel") };
    if (tool.state !== "ready") return tool;
    signal.throwIfAborted();
    const who = await vercel.whoami(signal).catch((error: unknown) => {
      if (error instanceof CloudRefusal && error.status === 401) return null;
      throw error;
    });
    if (who === undefined) return { state: "missing", fix: installCommand("vercel") };
    if (who === null || !isSignedIn(who.stdout)) return { state: "signed-out", problem: null };
    return readAccount(vercel, await settings.load(), signal);
  };

  const refresh = async (signal: AbortSignal): Promise<void> => {
    reading = true;
    let next: CloudAccount;
    try {
      next = await track(find(signal));
    } catch (error) {
      if (signal.aborted) return;
      next = { state: "unread", problem: cloudProblem(error) };
    }
    const isStale = (): boolean => signal.aborted;
    if (isStale()) return;
    if (next.state === "connected" || next.state === "signed-out") {
      await vercel.keepConnected(next.state === "connected").catch((error: unknown) => {
        console.error("Satellite could not note the Vercel connection", error);
      });
    }
    if (isStale()) return;
    reading = false;
    show(next);
  };

  const signIn = async (signal: AbortSignal): Promise<void> => {
    let printed = "";
    let code: string | null = null;
    show({ state: "signing-in", code });
    try {
      const run = await track(
        vercel.run(["login"], {
          timeoutMs: loginMs,
          signal,
          onOutput: (text) => {
            if (code !== null || signal.aborted) return;
            printed += text;
            code = deviceCode.exec(printed)?.[1] ?? null;
            if (code !== null) show({ state: "signing-in", code });
          },
        }),
      );
      if (signal.aborted) return;
      if (run?.exitCode === 0) {
        show({ state: "reading" });
        await refresh(signal);
        return;
      }
      show({ state: "signed-out", problem: "Vercel didn't finish the sign-in. Try again." });
    } catch (error) {
      if (signal.aborted) return;
      const late = "That code ran out. Connect again for a new one.";
      show({ state: "signed-out", problem: ranOut(error) ? late : cloudProblem(error) });
    }
  };

  const signOut = async (): Promise<void> => {
    await Promise.all([setup.settled(), copies.settled()]);
    const run = await vercel.run(["logout"], { timeoutMs: answerMs }).catch(() => undefined);
    await refresh(begin());
    const out = account.state === "signed-out";
    if (out) await settings.save({ team: null, people: null });
    if (run?.exitCode === 0) return;
    throw new BridgeFailure(
      "failed",
      out
        ? "Satellite is signed out here, but Vercel may still list the sign-in. End it on vercel.com."
        : "Vercel didn't sign out. Try again.",
    );
  };

  const allow = () => {
    if (stopped || signingOut) throw new BridgeFailure("refused", "Satellite is signing out.");
  };

  const checkTeam = async (): Promise<void> => {
    if (!checkable.has(account.state)) throw new BridgeFailure("refused", notConnected);
    const signal = begin();
    await refresh(signal);
    if (signal.aborted) throw new BridgeFailure("limit", "Vercel changed meanwhile. Try again.");
    const team = usableTeam(account);
    if (team === undefined) {
      throw new BridgeFailure("failed", "Satellite couldn't check who is on that team. Try again.");
    }
    if (account.state !== "connected") throw new BridgeFailure("refused", notConnected);
    if (team === null) {
      throw new BridgeFailure("refused", "Pick a team only you are on, or trust its people first.");
    }
  };

  let checking: Promise<void> | undefined;
  const recheckTeam = (): Promise<void> =>
    (checking ??= checkTeam().finally(() => {
      checking = undefined;
    }));

  const readyBase = async () => {
    allow();
    await recheckTeam();
    await setup.known();
    const { base, web: app, working } = setup.view();
    if (working !== null) {
      throw new BridgeFailure("limit", "Satellite is still setting the cloud up. Try again.");
    }
    if (base.state === "unread") throw new BridgeFailure("failed", base.problem);
    if (base.state !== "ready") {
      throw new BridgeFailure("refused", "Set up the base sandbox in Settings, Cloud, first.");
    }
    if (app.state !== "ready" || !app.guarded) {
      throw new BridgeFailure("refused", "Deploy the web app in Settings, Cloud, first.");
    }
    return base;
  };

  const paceBrowser = () => {
    if (now() - lastBrowser < browserGapMs) {
      throw new BridgeFailure("limit", "Satellite just opened Vercel. Try again in a moment.");
    }
    lastBrowser = now();
  };

  return {
    handlers: {
      "cloud.state": ({ look }, owner) => {
        const isFirst = look === true && !looks;
        if (look === true) looks = true;
        if (!watching.has(owner)) {
          watching.add(owner);
          owner.onGone(() => {
            watching.delete(owner);
            if (watching.size > 0) return;
            copies.forgetDismissed();
            onNeeding([]);
          });
        }
        if (looks && account.state !== "signing-in" && !reading && !signingOut && !stopped) {
          if (isFirst || unread.has(account.state)) show({ state: "reading" });
          void refresh(begin());
        }
        return Promise.resolve(view());
      },
      "cloud.connect": async () => {
        allow();
        looks = true;
        if (account.state !== "signing-in") {
          paceBrowser();
          void signIn(begin());
          return {};
        }
        if (account.code === null) return {};
        paceBrowser();
        await openAddress(deviceAddress(account.code)).catch((error: unknown) => {
          console.error("Vercel's page could not be opened", error);
          throw new BridgeFailure("failed", "Satellite couldn't open Vercel in your browser.");
        });
        return {};
      },
      "cloud.cancel": () => {
        allow();
        if (account.state === "signing-in") {
          begin();
          show({ state: "signed-out", problem: null });
        }
        return Promise.resolve({});
      },
      "cloud.sign-out": async () => {
        allow();
        signingOut = true;
        begin();
        follow(null);
        try {
          await track(signOut());
        } finally {
          signingOut = false;
        }
        return {};
      },
      "cloud.team": async ({ team, people }) => {
        allow();
        if (account.state !== "connected" || !account.teams.some(({ id }) => id === team)) {
          throw new BridgeFailure("not-found", "That team isn't on this Vercel account.");
        }
        await settings.save({ team, people });
        if (!signingOut) await refresh(begin());
        return {};
      },
      "cloud.base": async ({ region }) => {
        allow();
        await recheckTeam();
        setup.setUp(region);
        return {};
      },
      "cloud.deploy": async () => {
        allow();
        await recheckTeam();
        setup.deploy();
        return {};
      },
      "cloud.repository": async ({ projectId }) => {
        allow();
        return { repository: await repositoryOf(projectId) };
      },
      "cloud.add": async (asked) => {
        const { agents, region } = await readyBase();
        if (agents[asked.agent] === null) {
          throw new BridgeFailure("refused", "Install that agent in Settings, Cloud, first.");
        }
        return { id: copies.add(asked, region) };
      },
      "cloud.add-deck": async () => {
        const { region } = await readyBase();
        return { id: copies.addDeck(region) };
      },
      "cloud.act": async ({ copy, act, ...seen }) => {
        allow();
        if (act !== "stop" && act !== "remove") await recheckTeam();
        await copies.act(copy, act, seen);
        return {};
      },
      "cloud.tune": async ({ copy, run, ...asked }) => {
        allow();
        await recheckTeam();
        await copies.tune(copy, asked, run);
        return {};
      },
      "cloud.setup": async ({ copy, setup: command, seenSetup, run }) => {
        allow();
        await recheckTeam();
        return copies.setUp(copy, command, seenSetup, run);
      },
      "cloud.variables": async ({ copy, variables, seenVariables, run }) => {
        allow();
        await recheckTeam();
        return copies.keepVariables(copy, variables, seenVariables, run);
      },
      "cloud.end": async ({ copy, session }) => {
        allow();
        await copies.close(copy, session);
        return {};
      },
      "cloud.processes": async ({ copy }, owner) => {
        return processesOf(copy, await copies.ask(copy, "processes.list", {}, pageSignal(owner)));
      },
      "cloud.stop-process": async ({ copy, pid, started }) => {
        await copies.ask(copy, "processes.stop", { pid, started });
        return {};
      },
      "cloud.agent": async ({ agent }) => {
        allow();
        await recheckTeam();
        setup.install(agent);
        return {};
      },
    },
    inbox: {
      dismiss: copies.dismiss,
      subject: copies.subject,
    },
    reads: { isCopy: copies.isCopy, inside: copies.inside, ask: copies.ask },
    sessions: {
      isCopy: copies.isCopy,
      status: copies.status,
      heard: copies.heard,
      async openBase(isClosed: () => boolean) {
        allow();
        await recheckTeam();
        if (isClosed()) throw new BridgeFailure("refused", "That terminal was closed.");
        return setup.open();
      },
      async open(copy, call) {
        allow();
        await recheckTeam();
        return copies.open(copy, call);
      },
    },
    async stopAll() {
      stopped = true;
      begin();
      await Promise.allSettled([...running, setup.stop(), copies.stop()]);
      await settings.flush();
    },
  };
}
