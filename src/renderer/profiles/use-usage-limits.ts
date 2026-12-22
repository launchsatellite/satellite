import { useEffect, useRef, useState } from "react";
import type { UsageLimits } from "../../shared/bridge-contract.ts";
import { profileTools, type ProfileTool } from "../../shared/profiles.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { tabLimit } from "../sessions/use-sessions.ts";
import type { Profiles } from "./use-profiles.tsx";

const restMs = 60_000;

export interface LimitsAccount {
  id: string | null;
  tool: ProfileTool;
  folder: string | null;
  profile: string | null;
}

export function limitsAccount(
  { loaded, failed, profileOf, unpicked }: Profiles,
  projectId: string | undefined,
  agent: string | null,
): LimitsAccount | null {
  const tool = profileTools.find((each) => each === agent);
  if (projectId === undefined || tool === undefined) return null;
  if (!loaded || failed || unpicked(projectId) !== undefined) return null;
  const profile = profileOf(projectId);
  const folder = profile?.parts[tool] ?? null;
  return profile === undefined || folder === null
    ? { id: null, tool, folder: null, profile: null }
    : { id: profile.id, tool, folder, profile: profile.name };
}

export function useUsageLimits(
  account: LimitsAccount | null,
  finished: string,
  away: boolean,
): UsageLimits | null {
  const id = account?.id ?? null;
  const tool = account?.tool;
  const key = account === null ? null : JSON.stringify([id, tool, account.folder]);
  const [read, setRead] = useState<ReadonlyMap<string, UsageLimits | null>>(new Map());
  const turnEnded = useRef<(() => void) | undefined>(undefined);
  const ended = useRef("");
  useEffect(() => {
    if (key === null || tool === undefined || away) return;
    let current = true;
    let askedAt = 0;
    let later: number | undefined;
    const ask = (fresh = false) => {
      window.clearTimeout(later);
      later = undefined;
      askedAt = Date.now();
      void invoke("profiles.limits", { id, tool, fresh }).then((result) => {
        if (!current) return;
        const limits = result.ok ? result.value.limits : null;
        setRead((before) => new Map(before).set(key, limits));
      });
    };
    const askOnFocus = () => {
      ask();
    };
    turnEnded.current = () => {
      later ??= window.setTimeout(
        () => {
          ask(true);
        },
        Math.max(0, askedAt + restMs - Date.now()),
      );
    };
    ask();
    window.addEventListener("focus", askOnFocus);
    return () => {
      current = false;
      turnEnded.current = undefined;
      window.clearTimeout(later);
      window.removeEventListener("focus", askOnFocus);
    };
  }, [key, id, tool, away]);
  useEffect(() => {
    const before = new Set(ended.current.split(" "));
    ended.current = finished;
    if (finished.split(" ").some((tab) => tab !== "" && !before.has(tab))) turnEnded.current?.();
  }, [finished]);
  return key === null ? null : (read.get(key) ?? null);
}

export function useLastAgent<T extends { key: string }>(
  agents: readonly T[],
  active: string | undefined,
): T | undefined {
  const [recent, setRecent] = useState<readonly string[]>([]);
  const shown = agents.find(({ key }) => key === active);
  if (shown !== undefined && recent[0] !== shown.key) {
    setRecent([shown.key, ...recent.filter((key) => key !== shown.key)].slice(0, tabLimit));
  }
  if (shown !== undefined) return shown;
  const last = recent.find((key) => agents.some((agent) => agent.key === key));
  return agents.find(({ key }) => key === last) ?? agents[0];
}
