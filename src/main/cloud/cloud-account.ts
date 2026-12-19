import type { CloudAccount, CloudView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { BridgeFailure, type BridgeHandlers, type BridgeOwner } from "../bridge/registry.ts";
import { installCommand } from "../platform/install-commands.ts";
import { ToolStopped } from "../platform/tools.ts";
import type { checkVercel } from "../tools/tool-check.ts";
import type { CloudSettingsFile } from "./cloud-settings.ts";
import { deviceAddress, deviceCode, isSignedIn, readAccount } from "./vercel-account.ts";
import type { Vercel } from "./vercel-command.ts";

type CloudChannel =
  "cloud.state" | "cloud.connect" | "cloud.cancel" | "cloud.sign-out" | "cloud.team";
export interface CloudAccountOptions {
  readonly shown: boolean;
  readonly vercel: Vercel;
  readonly settings: CloudSettingsFile;
  readonly check: typeof checkVercel;
  readonly openAddress: (address: string) => Promise<void>;
}

const loginMs = 15 * 60_000;
const answerMs = 30_000;
const problemChars = 300;

function problemOf(error: unknown): string {
  if (error instanceof ToolStopped) return "Vercel didn't answer in time.";
  const message = error instanceof Error ? visibleText(error.message).slice(0, problemChars) : "";
  return message === "" ? "Vercel didn't answer." : message;
}

export function createCloudAccount({
  shown,
  vercel,
  settings,
  check,
  openAddress,
}: CloudAccountOptions): Pick<BridgeHandlers, CloudChannel> {
  const watching = new Set<BridgeOwner>();
  let account: CloudAccount = { state: "reading" };
  let task = new AbortController();
  let reading: Promise<void> | undefined;

  const show = (next: CloudAccount) => {
    account = next;
    const view: CloudView = { account };
    for (const owner of watching) owner.emit("cloud.changed", view);
  };

  const begin = (): AbortSignal => {
    task.abort();
    task = new AbortController();
    reading = undefined;
    return task.signal;
  };

  const find = async (signal: AbortSignal): Promise<CloudAccount> => {
    const tool = await check();
    if (tool.state === "too-old") return { ...tool, fix: installCommand("vercel") };
    if (tool.state !== "ready") return tool;
    const who = await vercel.run(["whoami", "--format", "json"], { timeoutMs: answerMs, signal });
    if (who === undefined) return { state: "missing", fix: installCommand("vercel") };
    if (!isSignedIn(who.stdout)) return { state: "signed-out", problem: null };
    return readAccount(vercel.sender, await settings.load());
  };

  const refresh = (signal: AbortSignal): Promise<void> => {
    const found = find(signal)
      .catch((error: unknown) => ({ state: "unread" as const, problem: problemOf(error) }))
      .then((next) => {
        if (!signal.aborted) show(next);
      })
      .finally(() => {
        if (reading === found) reading = undefined;
      });
    reading = found;
    return found;
  };

  const signIn = async (signal: AbortSignal): Promise<void> => {
    let printed = "";
    let code: string | null = null;
    show({ state: "signing-in", code });
    try {
      const run = await vercel.run(["login"], {
        timeoutMs: loginMs,
        signal,
        onOutput: (text) => {
          if (code !== null || signal.aborted) return;
          printed += text;
          code = deviceCode.exec(printed)?.[1] ?? null;
          if (code === null) return;
          show({ state: "signing-in", code });
          void openAddress(deviceAddress(code)).catch(() => undefined);
        },
      });
      if (signal.aborted) return;
      if (run?.exitCode === 0) {
        show({ state: "reading" });
        await refresh(signal);
        return;
      }
      show({ state: "signed-out", problem: "Vercel didn't finish the sign-in. Try again." });
    } catch (error) {
      if (signal.aborted) return;
      const late = error instanceof ToolStopped;
      const problem = late ? "That code ran out. Connect again for a new one." : problemOf(error);
      show({ state: "signed-out", problem });
    }
  };

  const allow = () => {
    if (!shown) throw new BridgeFailure("refused", "Cloud isn't part of this build yet.");
  };

  return {
    "cloud.state": (_request, owner) => {
      if (!shown) return Promise.resolve(null);
      if (!watching.has(owner)) {
        watching.add(owner);
        owner.onGone(() => {
          watching.delete(owner);
        });
      }
      if (account.state !== "signing-in" && reading === undefined) void refresh(begin());
      return Promise.resolve({ account });
    },
    "cloud.connect": async () => {
      allow();
      if (account.state !== "signing-in") {
        void signIn(begin());
        return {};
      }
      if (account.code !== null) await openAddress(deviceAddress(account.code));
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
      const signal = begin();
      const run = await vercel.run(["logout"], { timeoutMs: answerMs }).catch(() => undefined);
      await refresh(signal);
      if (run?.exitCode !== 0) {
        throw new BridgeFailure("failed", "Vercel didn't sign out. Try again.");
      }
      await settings.save({ version: 1, team: null, people: null });
      return {};
    },
    "cloud.team": async ({ team, people }) => {
      allow();
      if (account.state !== "connected" || !account.teams.some(({ id }) => id === team)) {
        throw new BridgeFailure("not-found", "That team isn't on this Vercel account.");
      }
      await settings.save({ version: 1, team, people });
      await refresh(begin());
      return {};
    },
  };
}
