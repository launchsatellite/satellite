import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  bridgeLimits,
  type AgentKey,
  type CloudCopyView,
  type SessionEnding,
  type SessionStatus,
  type TurnFailure,
  type WorkspaceKey,
  type WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { choiceOf, isCustomAgent, type AgentChoice } from "../agents/agent-choices.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { needsSince } from "../inbox/inbox.ts";
import { needsYou } from "../../shared/needs-you.ts";
import { nextNeed } from "../inbox/need-order.ts";
import type { PixelState } from "../ui/status-pixel.tsx";
import type { Notify } from "../ui/toast.tsx";
import { agentHere, type AgentHere, type WorkPlace } from "./agent-here.ts";
import { copyTabChanges } from "./copy-tabs.ts";
import { titleName } from "../../shared/title-name.ts";
import { sessionNames, terminalName, type Program } from "./session-names.ts";
import { mostUrgent, shownStatus, type SeenTurns, type ShownStatus } from "./session-pixel.ts";

interface OpenTab {
  key: string;
  program: Program;
  agent: AgentKey | null;
  agentName: string;
  terminalId: string;
  number: number;
  opened: number;
  title: string | null;
  workspace: WorkspaceRef;
  resume: boolean;
  chosen: boolean;
  status: SessionStatus;
  failure: TurnFailure | null;
  ending: SessionEnding | null;
  hooksOff: boolean;
  reported: boolean;
  needsSince: number | null;
  askedAt: number | null;
  since: number;
  firstMessage: string | undefined;
  inCopy: boolean;
  detached: boolean;
  listed: boolean;
  over: boolean;
}
export interface SessionTab extends Omit<OpenTab, "status"> {
  status: ShownStatus;
  name: string;
}
export interface Sessions {
  tabsOf: (ref: WorkspaceRef) => SessionTab[];
  agentsOf: (ref: WorkspaceRef) => SessionTab[];
  all: SessionTab[];
  agents: SessionTab[];
  listed: SessionTab[];
  activeOf: (ref: WorkspaceRef) => string | undefined;
  activeAgentOf: (ref: WorkspaceRef) => string | undefined;
  open: (ref: WorkspaceRef, agent: AgentKey, resume: boolean, firstMessage?: string) => boolean;
  openTerminal: (ref: WorkspaceRef) => boolean;
  showStart: (ref: WorkspaceRef) => void;
  resumesQuietly: (ref: WorkspaceRef) => boolean;
  resumeQuietly: (ref: WorkspaceRef) => string | undefined;
  resumeOnClick: (ref: WorkspaceRef) => void;
  restart: (key: string) => void;
  reconnect: (key: string) => void;
  detachCopy: (projectId: string) => void;
  isCopy: (projectId: string) => boolean;
  connected: number;
  restartProject: (projectId: string) => void;
  refused: (terminalId: string) => void;
  close: (key: string) => void;
  activate: (key: string) => void;
  attach: (key: string) => void;
  retitle: (terminalId: string, title: string | null) => void;
  move: (key: string, before: string | null) => void;
  forgetWorkspace: (ref: WorkspaceRef) => void;
  forgetGone: (gone: readonly { ref: WorkspaceRef; name: string | null }[]) => void;
  forgetProject: (projectId: string) => void;
  see: (ref: WorkspaceRef) => void;
  pixelFor: (projectId: string, workspace: WorkspaceKey) => PixelState;
  workingSince: (ref: WorkspaceRef) => number | undefined;
  unopened: (ref: WorkspaceRef) => boolean;
  workIn: (ref: WorkspaceRef) => AgentHere<SessionTab> | undefined;
}
interface State {
  tabs: OpenTab[];
  active: ReadonlyMap<string, string>;
  quiet: ReadonlySet<string>;
  seen: SeenTurns;
}

export const tabLimit = bridgeLimits.terminals;
export const tabLimitSentence = `Satellite keeps ${String(tabLimit)} sessions and terminals open at most. Close one first.`;

function stoppedSentence(names: readonly string[]): string {
  if (names.length === 1)
    return `Everything open in ${names.join("")} stopped, since its folder is gone.`;
  const named =
    names.length > 3
      ? `${String(names.length)} workspaces`
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
  return `Everything open in ${named} stopped, since their folders are gone.`;
}

function programOf(agent: AgentKey | null): Program {
  if (agent === null) return "shell";
  return isCustomAgent(agent) ? "custom" : agent;
}

function newTab(
  { agent, name }: { agent: AgentKey | null; name: string },
  ref: WorkspaceRef,
  number: number,
  opened: number,
): OpenTab {
  return {
    key: crypto.randomUUID(),
    program: programOf(agent),
    agent,
    agentName: name,
    terminalId: crypto.randomUUID(),
    number,
    opened,
    title: null,
    workspace: { projectId: ref.projectId, workspace: ref.workspace },
    resume: false,
    chosen: true,
    status: "idle",
    failure: null,
    ending: null,
    hooksOff: false,
    reported: false,
    needsSince: null,
    askedAt: null,
    since: Date.now(),
    firstMessage: undefined,
    inCopy: false,
    detached: false,
    listed: false,
    over: false,
  };
}

function copyTab(
  copy: string,
  session: CloudCopyView["sessions"][number],
  choices: readonly AgentChoice[],
  opened: number,
): OpenTab {
  const { id, program, workspace, status, failure, reported, activeAt } = session;
  const agent = session.agent ?? (program === "custom" ? null : agentOf(program));
  const choice = choices.find((one) => one.agent === agent);
  const name = program === "shell" ? terminalName : (choice?.name ?? "Custom agent");
  const tab = newTab({ agent, name }, { projectId: copy, workspace }, opened, opened);
  return {
    ...tab,
    ...{
      terminalId: id,
      status,
      failure,
      reported,
      since: activeAt,
      chosen: false,
      askedAt: session.since,
    },
    ...{ title: copyTitle(session), inCopy: true, detached: true, listed: true },
  };
}

function agentOf(program: CloudCopyView["sessions"][number]["program"]): AgentKey | null {
  return program === "claude" || program === "codex" || program === "grok" ? program : null;
}

function copyTitle({ program, title }: CloudCopyView["sessions"][number]): string | null {
  if (program !== "claude" && program !== "codex") return null;
  return titleName(title, program) ?? null;
}

export function turnEnded(tab: Pick<SessionTab, "status" | "failure">): boolean {
  return tab.status === "done" || tab.failure !== null;
}

function placeOf(ref: WorkspaceRef): string {
  return `${ref.projectId}/${ref.workspace}`;
}

function isAgent(tab: Pick<OpenTab, "program">): boolean {
  return tab.program !== "shell";
}

function inPlace(tab: Pick<OpenTab, "workspace">, place: string): boolean {
  return placeOf(tab.workspace) === place;
}

function statusOf({ program, status, ending, reported }: OpenTab): ShownStatus {
  if (program !== "custom" || reported) return status;
  return status === "stopped" || ending !== null ? "stopped" : "running";
}

export function isRunning(tab: { status: ShownStatus; ending: SessionEnding | null }): boolean {
  return tab.status !== "stopped" && tab.ending === null;
}

export function liveIn(tabs: readonly SessionTab[]): string {
  return tabs
    .filter((tab) => tab.status !== "stopped")
    .map((tab) => tab.terminalId)
    .sort()
    .join(" ");
}

function restarted(tab: OpenTab): OpenTab {
  return {
    ...tab,
    terminalId: crypto.randomUUID(),
    title: null,
    resume: false,
    chosen: true,
    status: "idle",
    failure: null,
    ending: null,
    hooksOff: false,
    reported: false,
    needsSince: null,
    since: Date.now(),
    firstMessage: undefined,
    listed: false,
    over: false,
  };
}

function withoutTabs(state: State, dropped: (tab: OpenTab) => boolean): State {
  const gone = state.tabs.filter(dropped);
  if (gone.length === 0) return state;
  const active = new Map(state.active);
  for (const tab of gone) {
    const place = placeOf(tab.workspace);
    if (active.get(place) !== tab.key) continue;
    const siblings = state.tabs.filter((other) => inPlace(other, place));
    const at = siblings.indexOf(tab);
    const next =
      siblings.slice(at + 1).find((other) => !dropped(other)) ??
      siblings
        .slice(0, at)
        .reverse()
        .find((other) => !dropped(other));
    if (next === undefined) active.delete(place);
    else active.set(place, next.key);
  }
  return { ...state, tabs: state.tabs.filter((tab) => !dropped(tab)), active };
}

function withTabMoved(state: State, key: string, before: string | null): State {
  const moved = state.tabs.find((tab) => tab.key === key);
  if (moved === undefined || key === before) return state;
  const place = placeOf(moved.workspace);
  const rest = state.tabs.filter((tab) => tab !== moved);
  const at =
    before === null
      ? rest.findLastIndex((tab) => inPlace(tab, place)) + 1
      : rest.findIndex((tab) => tab.key === before && inPlace(tab, place));
  if (at === -1 || (before === null && at === 0)) return state;
  return { ...state, tabs: rest.toSpliced(at, 0, moved) };
}

export function useSessions(
  notify: Notify,
  choices: readonly AgentChoice[],
  copies: readonly CloudCopyView[],
): Sessions {
  const [state, setState] = useState<State>({
    tabs: [],
    active: new Map(),
    quiet: new Set(),
    seen: new Map(),
  });
  const [work, setWork] = useState<ReadonlyMap<string, readonly WorkPlace[]>>(new Map());
  const numbers = useRef(new Map<string, number>());
  const quietTried = useRef(new Set<string>());
  const count = useRef(0);
  const tabs = useRef(state.tabs);
  const opened = useRef(0);
  useLayoutEffect(() => {
    count.current = state.tabs.filter(({ detached }) => !detached).length;
    tabs.current = state.tabs;
  }, [state.tabs]);
  const copyIds = useRef<ReadonlySet<string>>(new Set());
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const before = copyIds.current;
    copyIds.current = new Set(copies.map(({ id }) => id));
    setState((current) => {
      const { added, dropped, heard, ended } = copyTabChanges(current.tabs, before, copies, closed);
      const isSame = (tab: OpenTab) => {
        const { terminalId, status, failure, reported, detached, title, listed, over } = tab;
        const session = heard.get(terminalId);
        if (session === undefined) return over || !ended.has(terminalId);
        return (
          listed &&
          !over &&
          session.status === status &&
          session.failure === failure &&
          session.reported === reported &&
          (!needsYou(status) || session.since === tab.askedAt) &&
          (!detached || copyTitle(session) === title)
        );
      };
      if (added.length === 0 && dropped.size === 0 && current.tabs.every(isSame)) return current;
      const kept = withoutTabs(current, ({ terminalId }) => dropped.has(terminalId));
      const listed = kept.tabs.map((tab): OpenTab => {
        if (isSame(tab)) return tab;
        const session = heard.get(tab.terminalId);
        if (session === undefined)
          return { ...tab, status: "stopped", needsSince: null, over: true };
        const { status, failure, reported } = session;
        return {
          ...tab,
          ...{ status, failure, reported, listed: true, over: false },
          title: tab.detached ? copyTitle(session) : tab.title,
          needsSince: needsSince(
            session.since === tab.askedAt ? tab : { status, needsSince: null },
            status,
            nextNeed,
          ),
          askedAt: session.since,
          since: tab.status === status ? tab.since : Date.now(),
        };
      });
      const highest = Math.max(0, ...listed.map(({ opened: at }) => at));
      const news = added.map(({ copy, session }, index) => {
        const tab = copyTab(copy, session, choices, highest + index + 1);
        return { ...tab, needsSince: needsSince(tab, session.status, nextNeed) };
      });
      const active = new Map(kept.active);
      for (const tab of news) {
        const place = placeOf(tab.workspace);
        if (!active.has(place)) active.set(place, tab.key);
      }
      return { ...kept, tabs: [...listed, ...news], active };
    });
    setWork((current) => {
      const next = new Map(current);
      for (const { state: copyState, sessions } of copies) {
        if (copyState !== "on") continue;
        for (const { id, places } of sessions) next.set(id, places);
      }
      return next;
    });
  }, [copies, choices, closed]);
  useEffect(
    () =>
      subscribe("sessions.status", ({ id, status, failure, hooksOff, reported }) => {
        setState((current) =>
          current.tabs.some(
            (tab) =>
              tab.terminalId === id &&
              (tab.status !== status ||
                tab.failure !== failure ||
                tab.hooksOff !== hooksOff ||
                tab.reported !== reported),
          )
            ? {
                ...current,
                tabs: current.tabs.map((tab) =>
                  tab.terminalId === id
                    ? {
                        ...tab,
                        status,
                        failure,
                        hooksOff,
                        reported,
                        needsSince: needsSince(tab, status, nextNeed),
                        since:
                          tab.status === status &&
                          (tab.program !== "custom" || tab.reported === reported)
                            ? tab.since
                            : Date.now(),
                      }
                    : tab,
                ),
              }
            : current,
        );
      }),
    [],
  );
  useEffect(
    () =>
      subscribe("sessions.work", ({ id, places }) => {
        setWork((current) => {
          const next = new Map(
            [...current].filter(([terminalId]) =>
              tabs.current.some((tab) => tab.terminalId === terminalId),
            ),
          );
          if (tabs.current.some((tab) => tab.terminalId === id)) next.set(id, places);
          return next;
        });
      }),
    [],
  );
  useEffect(
    () =>
      subscribe("terminal.exit", ({ id, ending }) => {
        setState((current) =>
          current.tabs.some((tab) => tab.terminalId === id && !tab.inCopy && tab.ending !== ending)
            ? {
                ...current,
                tabs: current.tabs.map((tab) => (tab.terminalId === id ? { ...tab, ending } : tab)),
              }
            : current,
        );
      }),
    [],
  );
  const openTab = useCallback(
    (
      ref: WorkspaceRef,
      agent: AgentKey,
      launch: Pick<OpenTab, "resume" | "chosen" | "firstMessage">,
    ) => {
      if (count.current >= tabLimit) return undefined;
      count.current += 1;
      const place = placeOf(ref);
      quietTried.current.add(place);
      const taken = tabs.current.filter((tab) => placeOf(tab.workspace) === place);
      const number =
        Math.max(numbers.current.get(place) ?? 0, ...taken.map((tab) => tab.number)) + 1;
      numbers.current.set(place, number);
      opened.current += 1;
      const tab = {
        ...newTab(choiceOf(choices, agent), ref, number, opened.current),
        ...launch,
        inCopy: copyIds.current.has(ref.projectId),
      };
      setState((current) => ({
        ...current,
        tabs: [...current.tabs, tab],
        active: new Map(current.active).set(place, tab.key),
        quiet: new Set(current.quiet).add(place),
      }));
      return tab.key;
    },
    [choices],
  );
  const activate = useCallback((key: string) => {
    setState((current) => {
      const tab = current.tabs.find((listed) => listed.key === key);
      if (tab === undefined) return current;
      return { ...current, active: new Map(current.active).set(placeOf(tab.workspace), key) };
    });
  }, []);
  const openTerminal = useCallback(
    (ref: WorkspaceRef) => {
      const place = placeOf(ref);
      const there = tabs.current.find((tab) => !isAgent(tab) && inPlace(tab, place));
      if (there !== undefined) {
        activate(there.key);
        return true;
      }
      if (count.current >= tabLimit) return false;
      count.current += 1;
      opened.current += 1;
      quietTried.current.add(place);
      const tab = {
        ...newTab({ agent: null, name: terminalName }, ref, 0, opened.current),
        inCopy: copyIds.current.has(ref.projectId),
      };
      tabs.current = [...tabs.current, tab];
      setState((current) => ({
        ...current,
        tabs: [...current.tabs, tab],
        active: new Map(current.active).set(place, tab.key),
        quiet: new Set(current.quiet).add(place),
      }));
      return true;
    },
    [activate],
  );
  const showStart = useCallback((ref: WorkspaceRef) => {
    setState((current) => {
      const active = new Map(current.active);
      active.delete(placeOf(ref));
      return { ...current, active };
    });
  }, []);
  const open = useCallback(
    (ref: WorkspaceRef, agent: AgentKey, resume: boolean, firstMessage?: string) =>
      openTab(ref, agent, { resume, chosen: true, firstMessage }) !== undefined,
    [openTab],
  );
  const resumeQuietly = useCallback(
    (ref: WorkspaceRef) =>
      quietTried.current.has(placeOf(ref))
        ? undefined
        : openTab(ref, "claude", { resume: true, chosen: false, firstMessage: undefined }),
    [openTab],
  );
  const resumeOnClick = useCallback((ref: WorkspaceRef) => {
    const place = placeOf(ref);
    quietTried.current.add(place);
    setState((current) => ({ ...current, quiet: new Set(current.quiet).add(place) }));
  }, []);
  const endInCopy = useCallback(
    ({ terminalId, workspace }: OpenTab) => {
      setClosed((current) => new Set(current).add(terminalId));
      void invoke("cloud.end", { copy: workspace.projectId, session: terminalId }).then(
        (answer) => {
          if (answer.ok) return;
          setClosed((current) => new Set([...current].filter((id) => id !== terminalId)));
          notify(answer.error.message, "error");
        },
      );
    },
    [notify],
  );
  const reconnect = useCallback((key: string) => {
    setState((current) => ({
      ...current,
      tabs: current.tabs.map((tab) =>
        tab.key === key && tab.inCopy ? { ...tab, detached: true } : tab,
      ),
    }));
  }, []);
  const detachCopy = useCallback((projectId: string) => {
    setState((current) => ({
      ...current,
      tabs: current.tabs.map((tab) =>
        tab.inCopy && tab.listed && tab.workspace.projectId === projectId
          ? { ...tab, detached: true }
          : tab,
      ),
    }));
  }, []);
  const restart = useCallback(
    (key: string) => {
      const old = tabs.current.find((one) => one.key === key);
      if (old?.inCopy === true) endInCopy(old);
      setState((current) => ({
        ...current,
        tabs: current.tabs.map((tab) => (tab.key === key ? restarted(tab) : tab)),
      }));
    },
    [endInCopy],
  );
  const restartProject = useCallback((projectId: string) => {
    setState((current) => ({
      ...current,
      tabs: current.tabs.map((tab) =>
        tab.workspace.projectId === projectId && isRunning(tab) ? restarted(tab) : tab,
      ),
    }));
  }, []);
  const refused = useCallback((terminalId: string) => {
    setState((current) => ({
      ...current,
      tabs: current.tabs.map((tab) =>
        tab.terminalId === terminalId && tab.program === "custom" && !tab.inCopy
          ? { ...tab, status: "stopped" }
          : tab,
      ),
    }));
  }, []);
  const attach = useCallback(
    (key: string) => {
      const tab = tabs.current.find((one) => one.key === key);
      if (tab?.detached !== true) return;
      if (count.current >= tabLimit) {
        notify(tabLimitSentence, "error");
        return;
      }
      count.current += 1;
      setState((current) => ({
        ...current,
        tabs: current.tabs.map((one) => (one.key === key ? { ...one, detached: false } : one)),
      }));
    },
    [notify],
  );
  const close = useCallback(
    (key: string) => {
      const tab = tabs.current.find((one) => one.key === key);
      if (tab?.inCopy === true) endInCopy(tab);
      setState((current) => withoutTabs(current, (tab) => tab.key === key));
    },
    [endInCopy],
  );
  const retitle = useCallback((terminalId: string, title: string | null) => {
    setState((current) =>
      current.tabs.some((tab) => tab.terminalId === terminalId && tab.title !== title)
        ? {
            ...current,
            tabs: current.tabs.map((tab) =>
              tab.terminalId === terminalId ? { ...tab, title } : tab,
            ),
          }
        : current,
    );
  }, []);
  const move = useCallback((key: string, before: string | null) => {
    setState((current) => withTabMoved(current, key, before));
  }, []);
  const forgetWorkspace = useCallback((ref: WorkspaceRef) => {
    const place = placeOf(ref);
    numbers.current.delete(place);
    setState((current) => withoutTabs(current, (tab) => inPlace(tab, place)));
  }, []);
  const forgetGone = useCallback(
    (gone: readonly { ref: WorkspaceRef; name: string | null }[]) => {
      for (const { ref } of gone) forgetWorkspace(ref);
      const names = gone.flatMap(({ name }) => (name === null ? [] : [name]));
      if (names.length > 0) notify(stoppedSentence(names), "notice");
    },
    [forgetWorkspace, notify],
  );
  const forgetProject = useCallback((projectId: string) => {
    for (const place of numbers.current.keys()) {
      if (place.startsWith(`${projectId}/`)) numbers.current.delete(place);
    }
    setState((current) => withoutTabs(current, (tab) => tab.workspace.projectId === projectId));
  }, []);
  const see = useCallback((ref: WorkspaceRef) => {
    setState((current) => {
      const unseen = current.tabs.filter(
        (tab) =>
          inPlace(tab, placeOf(ref)) &&
          tab.status === "done" &&
          current.seen.get(tab.key) !== tab.since,
      );
      if (unseen.length === 0) return current;
      const seen = new Map(
        current.tabs.flatMap((tab): [string, number][] => {
          const since = current.seen.get(tab.key);
          return since === undefined ? [] : [[tab.key, since]];
        }),
      );
      for (const tab of unseen) seen.set(tab.key, tab.since);
      return { ...current, seen };
    });
  }, []);
  const named = useMemo(() => {
    const names = sessionNames(state.tabs);
    return state.tabs.map((tab): SessionTab => ({
      ...tab,
      status: statusOf(tab),
      name: names.get(tab.key) ?? "",
    }));
  }, [state.tabs]);
  return useMemo(() => {
    const agents = named.filter(isAgent);
    const tabsOf = (ref: WorkspaceRef) => named.filter((tab) => inPlace(tab, placeOf(ref)));
    const agentsOf = (ref: WorkspaceRef) => agents.filter((tab) => inPlace(tab, placeOf(ref)));
    const workIn = (ref: WorkspaceRef) => agentHere(agents, work, ref);
    return {
      tabsOf,
      agentsOf,
      all: named,
      agents,
      listed: agents.map((tab) => ({ ...tab, status: shownStatus(tab, state.seen) })),
      activeOf: (ref) => state.active.get(placeOf(ref)),
      activeAgentOf: (ref) => {
        const here = agentsOf(ref);
        const active = state.active.get(placeOf(ref));
        return (here.find((tab) => tab.key === active) ?? here[0])?.key;
      },
      open,
      openTerminal,
      showStart,
      resumesQuietly: (ref) => !state.quiet.has(placeOf(ref)),
      resumeQuietly,
      resumeOnClick,
      restart,
      restartProject,
      refused,
      close,
      activate,
      attach,
      reconnect,
      detachCopy,
      isCopy: (projectId) => copies.some(({ id }) => id === projectId),
      connected: state.tabs.filter(({ detached }) => !detached).length,
      retitle,
      move,
      forgetWorkspace,
      forgetGone,
      forgetProject,
      see,
      pixelFor: (projectId, workspace) =>
        mostUrgent([
          ...agentsOf({ projectId, workspace }).map((tab) => shownStatus(tab, state.seen)),
          ...(workIn({ projectId, workspace })?.active === true ? (["working"] as const) : []),
        ]),
      workingSince: (ref) => {
        const working = agentsOf(ref).filter((tab) => tab.status === "working");
        return working.length === 0 ? undefined : Math.min(...working.map((tab) => tab.since));
      },
      unopened: (ref) => agentsOf(ref).some((tab) => shownStatus(tab, state.seen) === "done"),
      workIn,
    };
  }, [
    state,
    work,
    named,
    open,
    openTerminal,
    showStart,
    resumeQuietly,
    resumeOnClick,
    restart,
    restartProject,
    refused,
    close,
    activate,
    attach,
    reconnect,
    detachCopy,
    copies,
    retitle,
    move,
    forgetWorkspace,
    forgetGone,
    forgetProject,
    see,
  ]);
}
