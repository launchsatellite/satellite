import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AgentId,
  AgentKey,
  AgentState,
  InstallFix,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { choiceOf, isCustomAgent } from "../agents/agent-choices.ts";
import { useAgentChoices } from "../agents/agents-context.tsx";
import { invoke } from "../bridge/bridge-client.ts";
import {
  NoTiles,
  TileHeader,
  measuredCell,
  placeOrder,
  tileChrome,
  tileName,
  useSettledSize,
  type BoardTiles,
  type RepoTile,
} from "../board/board-tiles.tsx";
import { tileGap } from "../board/tile-layout.ts";
import {
  boardKeys,
  dividerRects,
  drawsAgent,
  dropAt,
  dropped,
  heldSize,
  stripBox,
  tileRects,
  type Drop,
  type Point,
  type TileRect,
} from "../board/board-layout.ts";
import {
  BoardDividers,
  BoardDrop,
  BoardStrip,
  EmptyStrip,
  CompactState,
  stripWidth,
} from "../board/board-stage.tsx";
import { useTileDrag } from "../board/use-tile-drag.ts";
import { TerminalView, type PromptTarget } from "../terminal/terminal-view.tsx";
import { Button } from "../ui/button.tsx";
import type { Notify } from "../ui/toast.tsx";
import {
  focusSessionEvent,
  focusedTerminal,
  promptSessionEvent,
  promptedTerminal,
} from "./focus-session.ts";
import { CommandButton } from "../commands/commands-context.tsx";
import { diffTabId, diffTabPanelId } from "../changes/diff-tab.tsx";
import { viewTabId, viewTabPanelId } from "../extensions/view-tabs.tsx";
import { fileTabId, fileTabPanelId } from "../files/file-tabs.tsx";
import { inDeck } from "../../shared/deck.ts";
import { useSharedNow } from "../ui/shared-now.ts";
import { AgentMenu } from "./agent-menu.tsx";
import { ageWords } from "./agent-here.ts";
import { stopSentence } from "./stop-reasons.ts";
import { SessionTabs, sessionPanelId, sessionTabId, type CentreFiles } from "./session-tabs.tsx";
import { tabLimit, tabLimitSentence, type Sessions } from "./use-sessions.ts";

export interface Holder {
  label: string;
  onGo: () => void;
}
export interface Lead {
  session: string;
  label: string;
  active: boolean;
  at: number;
  file: string | null;
  onGo: () => void;
}
interface Missing {
  agent: AgentKey;
  sentence: string;
  workspace: WorkspaceRef;
}
interface SessionsPaneProps {
  agent: AgentKey;
  onAgentUsed: (agent: AgentKey) => void;
  sessions: Sessions;
  selected: WorkspaceRef | null;
  holder: Holder | null;
  lead: Lead | null;
  tiled: BoardTiles | null;
  files: CentreFiles;
  fileHost: (host: HTMLDivElement | null) => void;
  diffPane: ReactNode;
  viewPane: ReactNode;
  onSessionsFront: () => void;
  closing: ReadonlySet<string>;
  onCloseSession: (key: string) => void;
  onMoveSession: (key: string, before: string | null) => void;
  resumeAllowed: boolean;
  onAskLink: (address: string) => void;
  onAskPaste: (text: string, paste: () => void) => void;
  notify: Notify;
  card: { tab: string; slot: HTMLElement } | null;
  onScreen: (tabs: string) => void;
  isCovered: boolean;
}

const updateFixes: Record<AgentId, InstallFix> = {
  claude: {
    kind: "address",
    text: "https://code.claude.com/docs/en/setup#update-claude-code",
  },
  codex: { kind: "address", text: "https://github.com/openai/codex#quickstart" },
  grok: { kind: "address", text: "https://docs.grok.com/build/overview#update" },
};
const heldSentence = {
  check:
    "Satellite can't confirm that Claude Code's last session here ended, so it won't resume it yet. Check again. If this stays, restart your computer and open Satellite right away.",
  restart:
    "Satellite can't confirm that Claude Code's last session here ended, so it won't resume it yet. If this stays, restart your computer and open Satellite right away.",
};
const missingLeads: Record<InstallFix["kind"] | "update", string> = {
  update: "Follow the steps at this address for the way you installed it.",
  command: "Run this in a terminal to install it.",
  address: "Follow the steps at this address to install it.",
};

function viewTabLabel(views: CentreFiles["views"]): string | undefined {
  const shown = views.open.find((view) => view.key === views.front);
  return shown === undefined ? undefined : viewTabId(shown.testKey);
}

function holdsTab(tabs: Sessions["all"], key: string | undefined): boolean {
  return key !== undefined && tabs.some((tab) => tab.key === key);
}

function InstallStep({ agent }: { agent: AgentId }) {
  const [fix, setFix] = useState<InstallFix>();
  useEffect(() => {
    let current = true;
    const check = async (): Promise<AgentState | undefined> => {
      if (agent !== "claude") {
        const found = await invoke(
          agent === "codex" ? "tools.check-codex" : "tools.check-grok",
          {},
        );
        return found.ok ? found.value : undefined;
      }
      const all = await invoke("tools.check", {});
      return all.ok ? all.value.claude : undefined;
    };
    void check().then((found) => {
      if (!current || found === undefined) return;
      if (found.state === "missing") setFix(found.fix);
      if (found.state === "too-old") setFix(updateFixes[agent]);
    });
    return () => {
      current = false;
    };
  }, [agent]);
  if (fix === undefined) return null;
  return (
    <div className="flex w-full max-w-[360px] flex-col items-center gap-1">
      <p className="text-[12px] text-fg2">
        {missingLeads[fix === updateFixes[agent] ? "update" : fix.kind]}
      </p>
      <code
        data-testid="agent-missing-fix"
        className="block w-full rounded-[6px] border border-ctl bg-side px-2 py-1 text-left font-mono text-[12px] break-words text-fg select-all"
      >
        {fix.text}
      </code>
    </div>
  );
}

const deckWelcome = (
  <>
    <span className="block font-display text-[24px] leading-tight font-bold tracking-[-0.02em] text-fg">
      Your room in Satellite
    </span>
    <span className="mt-2 block">
      Ask anything, try an idea, shape Satellite. One folder that's yours.
    </span>
  </>
);

function leadSentence(lead: Lead, now: number): string {
  const session = visibleText(lead.session);
  return lead.active
    ? `An agent from ${session} is working here.`
    : `The agent from ${session} finished here ${ageWords(now - lead.at)} ago.`;
}

function EmptyWorkspace({
  agent,
  workspace,
  holder,
  lead,
  missing,
  atLimit,
  inCopy,
  onOpen,
  onResumeQuietly,
  onCheckAgain,
}: {
  agent: AgentKey;
  workspace: WorkspaceRef;
  holder: Holder | null;
  lead: Lead | null;
  missing: Missing | undefined;
  atLimit: boolean;
  inCopy: boolean;
  onOpen: (agent: AgentKey, resume: boolean) => boolean;
  onResumeQuietly: (() => void) | undefined;
  onCheckAgain: () => void;
}) {
  const { projectId, workspace: key } = workspace;
  const [resumable, setResumable] = useState<boolean>();
  const [unconfirmed, setUnconfirmed] = useState<"check" | "restart" | null>(null);
  const [unchanged, setUnchanged] = useState(false);
  const [full, setFull] = useState(false);
  const [checked, setChecked] = useState(false);
  const open = (chosen: AgentKey, resume: boolean) => {
    setFull(!onOpen(chosen, resume));
  };
  const choices = useAgentChoices();
  const { name } = choiceOf(choices, agent);
  const now = useSharedNow();
  const startButton = (text: string, variant: "primary" | "secondary") => (
    <span className="inline-flex items-center gap-0.5">
      <Button
        variant={variant}
        size="large"
        className="rounded-r-[3px]"
        testId="start-session"
        onClick={({ detail }) => {
          if (detail < 2) open(agent, false);
        }}
      >
        {text}
      </Button>
      <AgentMenu
        label="Start another agent"
        testId="start-menu"
        size="large"
        look={variant}
        agent={agent}
        onAgent={(chosen) => {
          open(chosen, false);
        }}
        last={choices
          .filter((choice) => choice.listsSessions && !inCopy)
          .map((choice) => ({
            label: isCustomAgent(choice.agent)
              ? `Resume ${choice.name}`
              : `Resume a ${choice.name} session`,
            testId: `resume-${choice.testKey}`,
            run: () => {
              open(choice.agent, true);
            },
          }))}
      />
    </span>
  );
  const sentence = useRef<HTMLParagraphElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const latest = useRef<object>(undefined);
  const ask = useCallback(
    () => invoke("sessions.resumable", { workspace: { projectId, workspace: key } }),
    [projectId, key],
  );
  const show = (value: { resumable: boolean; unconfirmed: "check" | "restart" | null }) => {
    setUnconfirmed(value.unconfirmed);
    setResumable(value.resumable);
  };
  useEffect(() => {
    const request = {};
    latest.current = request;
    void ask().then((result) => {
      if (latest.current !== request) return;
      show(result.ok ? result.value : { resumable: false, unconfirmed: null });
    });
    return () => {
      latest.current = undefined;
    };
  }, [ask]);
  const checkAgain = async () => {
    const request = {};
    latest.current = request;
    setChecked(true);
    onCheckAgain();
    setUnchanged(false);
    const result = await ask();
    if (latest.current !== request) return;
    setUnchanged(!result.ok || result.value.unconfirmed === "check");
    if (result.ok) show(result.value);
  };
  const quietly = resumable === true && onResumeQuietly !== undefined;
  const resumingQuietly = quietly && !atLimit;
  const limited = atLimit && (full || quietly);
  useEffect(() => {
    if (resumingQuietly) onResumeQuietly();
  }, [resumingQuietly, onResumeQuietly]);
  useEffect(() => {
    if (resumable === undefined || resumingQuietly) return;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && focused.isConnected) return;
    if (checked) sentence.current?.focus();
    else actions.current?.querySelector("button")?.focus();
  }, [resumable, unconfirmed, checked, resumingQuietly]);
  if (resumable === undefined || resumingQuietly) return <div className="flex-1" />;
  return (
    <div className="grid flex-1 grid-rows-[minmax(24px,2fr)_auto_minmax(24px,3fr)] justify-items-center overflow-y-auto p-6 text-center">
      <div className="row-start-2 flex flex-col items-center gap-6">
        <p
          ref={sentence}
          role={
            missing !== undefined || limited || unconfirmed !== null || checked
              ? "status"
              : undefined
          }
          tabIndex={-1}
          data-testid="sessions-empty"
          className="max-w-[480px] outline-none text-[16px] text-balance [overflow-wrap:anywhere] text-fg2"
        >
          {missing?.sentence ??
            (limited ? tabLimitSentence : undefined) ??
            (resumable
              ? "Your last session here can pick up where it left off."
              : unconfirmed !== null
                ? heldSentence[unconfirmed]
                : inDeck(projectId)
                  ? deckWelcome
                  : lead !== null
                    ? leadSentence(lead, now)
                    : holder === null
                      ? `No ${name} session here yet.`
                      : `This worktree is inside ${visibleText(holder.label)}, and Satellite hasn't seen an agent work here since it opened.`)}
          {lead !== null &&
            lead.active &&
            missing === undefined &&
            !limited &&
            !resumable &&
            unconfirmed === null && (
              <span data-testid="lead-step" className="mt-2 block text-[14px] text-dim">
                {lead.file === null
                  ? `Last step ${ageWords(now - lead.at)} ago.`
                  : `Last step ${ageWords(now - lead.at)} ago, in ${visibleText(lead.file)}.`}
              </span>
            )}
          {unchanged && <span className="mt-2 block">Still not confirmed.</span>}
        </p>
        {missing !== undefined && !isCustomAgent(missing.agent) && (
          <InstallStep key={missing.agent} agent={missing.agent} />
        )}
        <div
          ref={actions}
          data-guide="session"
          className="flex flex-wrap items-center justify-center gap-[10px]"
        >
          {resumable ? (
            <>
              <Button
                key="resume"
                size="large"
                testId="resume-session"
                onClick={({ detail }) => {
                  if (detail < 2) open("claude", true);
                }}
              >
                Resume session
              </Button>
              {startButton(`Start a new ${name} session`, "secondary")}
            </>
          ) : unconfirmed !== null ? (
            <>
              {unconfirmed === "check" && (
                <Button
                  key="check"
                  size="large"
                  testId="check-again"
                  onClick={() => {
                    void checkAgain();
                  }}
                >
                  Check again
                </Button>
              )}
              {startButton(`Start a new ${name} session`, "secondary")}
            </>
          ) : (
            <>
              {lead !== null && (
                <Button size="large" testId="go-to-lead" onClick={lead.onGo}>
                  <span className="max-w-[32ch] truncate">Go to {visibleText(lead.label)}</span>
                </Button>
              )}
              {startButton(
                lead === null && holder === null ? `Start ${name}` : `Start ${name} here`,
                lead === null ? "primary" : "secondary",
              )}
              {lead === null && holder !== null && (
                <Button
                  variant="secondary"
                  size="large"
                  testId="go-to-holder"
                  onClick={holder.onGo}
                >
                  <span className="max-w-[32ch] truncate">Go to {visibleText(holder.label)}</span>
                </Button>
              )}
            </>
          )}
        </div>
        <CommandButton
          command="terminal.open"
          variant="ghost"
          icon="terminal"
          testId="open-terminal-here"
        >
          Open a terminal
        </CommandButton>
      </div>
    </div>
  );
}

export function SessionsPane({
  agent,
  onAgentUsed,
  sessions,
  selected,
  holder,
  lead,
  tiled,
  files,
  fileHost,
  diffPane,
  viewPane,
  onSessionsFront,
  closing,
  onCloseSession,
  onMoveSession,
  resumeAllowed,
  onAskLink,
  onAskPaste,
  notify,
  card,
  onScreen,
  isCovered,
}: SessionsPaneProps) {
  const fileFront = tiled === null && files.front && files.active !== null;
  const diffFront = tiled === null && files.diff?.front === true;
  const viewFront = tiled === null && files.views.front !== null;
  const covered = fileFront || diffFront || viewFront;
  const tabs = selected === null ? [] : sessions.tabsOf(selected);
  const agents = selected === null ? [] : sessions.agentsOf(selected);
  const activeIn = tiled === null ? sessions.activeOf : sessions.activeAgentOf;
  const active = selected === null ? undefined : activeIn(selected);
  const shownTab = tabs.find((tab) => tab.key === active);
  const targets = useRef(new Map<string, PromptTarget>());
  const [missing, setMissing] = useState<readonly Missing[]>([]);
  const [claudeMissing, setClaudeMissing] = useState(false);
  const missingHere =
    missing.find(
      ({ workspace }) =>
        workspace.projectId === selected?.projectId && workspace.workspace === selected.workspace,
    ) ?? missing.find((one) => one.agent === agent);
  const sessionsFront = useRef(onSessionsFront);
  useEffect(() => {
    sessionsFront.current = onSessionsFront;
  }, [onSessionsFront]);
  useEffect(() => {
    let pending = 0;
    const front = (terminalId: string) => {
      sessionsFront.current();
      const asked = document.activeElement;
      window.clearTimeout(pending);
      pending = window.setTimeout(() => {
        const held = document.activeElement;
        if (held !== asked && held?.closest("[data-keeps-focus]") != null) return;
        targets.current.get(terminalId)?.focus();
      });
    };
    const receive = (event: Event) => {
      const terminalId = focusedTerminal(event);
      if (terminalId !== undefined) front(terminalId);
    };
    const prompt = (event: Event) => {
      const asked = promptedTerminal(event);
      if (asked === undefined) return;
      const target = targets.current.get(asked.terminalId);
      if (target === undefined) {
        asked.onDone("closed");
        return;
      }
      if (!target.bracketed()) {
        asked.onDone("unready");
        return;
      }
      asked.onDone("taken");
      target.paste(asked.text);
      front(asked.terminalId);
    };
    window.addEventListener(focusSessionEvent, receive);
    window.addEventListener(promptSessionEvent, prompt);
    return () => {
      window.clearTimeout(pending);
      window.removeEventListener(focusSessionEvent, receive);
      window.removeEventListener(promptSessionEvent, prompt);
    };
  }, []);
  const quietKey = useRef<string>(undefined);
  const { resumeQuietly } = sessions;
  const resumeHere = useCallback(() => {
    if (selected !== null) quietKey.current = resumeQuietly(selected) ?? quietKey.current;
  }, [selected, resumeQuietly]);
  const keptFocus = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (holdsTab(sessions.all, quietKey.current)) keptFocus.current = document.activeElement;
  }, [sessions.all]);
  useEffect(() => {
    if (!holdsTab(sessions.all, quietKey.current)) return;
    quietKey.current = undefined;
    const kept = keptFocus.current;
    keptFocus.current = null;
    if (kept instanceof HTMLElement && kept !== document.body && kept.isConnected) {
      kept.focus({ preventScroll: true });
    }
  }, [sessions.all]);
  const offerTarget = useCallback((id: string, target: PromptTarget) => {
    targets.current.set(id, target);
    return () => {
      if (targets.current.get(id) === target) targets.current.delete(id);
    };
  }, []);
  const stripShown =
    tiled === null &&
    (tabs.length > 0 ||
      files.paths.length > 0 ||
      files.diff !== null ||
      files.views.open.length > 0);
  const byOpening = useMemo(
    () => sessions.all.toSorted((one, other) => one.opened - other.opened),
    [sessions.all],
  );
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const area = useSettledSize(tiled === null ? null : stage);
  const tiles = tiled?.tiles ?? [];
  const focusedAt = tiles.findIndex((tile) => tile.tab.key === active);
  const filled = tiled?.filled === true;
  const board = tiled?.board;
  const cell = useMemo(() => (area === undefined ? undefined : measuredCell()), [area]);
  const placed = board === undefined ? [] : boardKeys(board.layout);
  const ordered = placeOrder(tiles, board?.layout);
  const strip = ordered.slice(placed.length);
  const boardFocus =
    board !== undefined && focusedAt !== -1 ? tiles[focusedAt]?.tab.key : undefined;
  const filledKey =
    filled && boardFocus !== undefined && placed.includes(boardFocus) ? boardFocus : undefined;
  const boardStrip =
    board !== undefined && board.laidOut && filledKey === undefined && strip.length > 0;
  const innerWidth =
    area === undefined
      ? undefined
      : Math.max(0, area.width - 2 * tileGap - (boardStrip ? stripWidth + tileGap : 0));
  const innerHeight = area === undefined ? undefined : Math.max(0, area.height - 2 * tileGap);
  const inner = useMemo(
    () =>
      innerWidth === undefined || innerHeight === undefined
        ? undefined
        : { width: innerWidth, height: innerHeight },
    [innerWidth, innerHeight],
  );
  const wholeWidth = area === undefined ? undefined : Math.max(0, area.width - 2 * tileGap);
  const onArea = board?.onArea;
  useEffect(() => {
    if (onArea === undefined || wholeWidth === undefined || innerHeight === undefined) return;
    if (cell !== undefined) onArea({ width: wholeWidth, height: innerHeight }, cell);
  }, [onArea, wholeWidth, innerHeight, cell]);
  const rects = new Map<string, TileRect>(
    board === undefined || inner === undefined
      ? []
      : filledKey !== undefined
        ? [[filledKey, { key: filledKey, x: 0, y: 0, ...inner }]]
        : tileRects(board.layout, inner).map((rect) => [rect.key, rect]),
  );
  const [resizing, setResizing] = useState(false);
  const tileAt = new Map(ordered.map((tile, index) => [tile.tab.key, index]));
  const shownKeys = byOpening
    .filter((tab) =>
      tiled === null ? tab.key === active && !covered && selected !== null : rects.has(tab.key),
    )
    .map((tab) => tab.key)
    .join(" ");
  useEffect(() => {
    onScreen(shownKeys);
  }, [onScreen, shownKeys]);
  const { attach, connected } = sessions;
  const waiting = byOpening
    .filter(
      ({ key, detached }) =>
        detached && (key === card?.tab || (!isCovered && shownKeys.split(" ").includes(key))),
    )
    .map(({ key }) => key)
    .join(" ");
  useEffect(() => {
    for (const key of waiting.split(" ")) if (key !== "") attach(key);
  }, [attach, waiting, connected]);
  const stripPlace =
    inner === undefined || board?.laidOut !== true || filledKey !== undefined
      ? undefined
      : stripBox(inner, boardStrip);
  const readDrop = (key: string, point: Point) =>
    board === undefined || inner === undefined || filledKey !== undefined
      ? undefined
      : dropAt(board.layout, inner, point, key, stripPlace);
  const onDrop = (key: string, drop: Drop) => {
    const tile = ordered.find((one) => one.tab.key === key);
    if (board === undefined || tile === undefined) return;
    if (drop.kind === "strip") {
      tiled?.onTakeOff(tile);
      return;
    }
    board.change(dropped(board.layout, key, drop));
    tiled?.onFocus(tile);
  };
  const { drag, start: startDrag } = useTileDrag(stage, tileGap, readDrop, onDrop);
  const nameOf = (key: string) =>
    visibleText(ordered.find((one) => one.tab.key === key)?.label ?? "");
  const chooseTile = (tile: RepoTile) => () => {
    tiled?.onChoose(tile);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      {tiled !== null && tiles.length === 0 && <NoTiles text={tiled.empty} />}
      {selected !== null && stripShown && (
        <SessionTabs
          agent={agent}
          tabs={tabs}
          active={active}
          files={files}
          onActivate={(key) => {
            onSessionsFront();
            sessions.activate(key);
          }}
          onStart={() => {
            onSessionsFront();
            sessions.showStart(selected);
          }}
          closing={closing}
          onClose={onCloseSession}
          onMove={onMoveSession}
        />
      )}
      {tiled === null &&
        selected !== null &&
        agents.length === 0 &&
        shownTab === undefined &&
        !covered && (
          <EmptyWorkspace
            key={`${selected.projectId}/${selected.workspace}`}
            agent={agent}
            workspace={selected}
            holder={holder}
            lead={lead}
            missing={missingHere}
            atLimit={sessions.connected >= tabLimit}
            inCopy={sessions.isCopy(selected.projectId)}
            onOpen={(chosen, resume) => sessions.open(selected, chosen, resume)}
            onResumeQuietly={
              resumeAllowed && !claudeMissing && sessions.resumesQuietly(selected)
                ? resumeHere
                : undefined
            }
            onCheckAgain={() => {
              sessions.resumeOnClick(selected);
            }}
          />
        )}
      <div
        ref={fileHost}
        role="tabpanel"
        id={fileTabPanelId}
        aria-labelledby={files.active === null ? undefined : fileTabId(files.active)}
        hidden={!fileFront}
        className="flex min-h-0 flex-1 flex-col"
      />
      <div
        role="tabpanel"
        id={diffTabPanelId}
        aria-labelledby={files.diff === null ? undefined : diffTabId}
        hidden={!diffFront}
        className="flex min-h-0 flex-1 flex-col"
      >
        {diffPane}
      </div>
      <div
        role="tabpanel"
        id={viewTabPanelId}
        aria-labelledby={viewTabLabel(files.views)}
        hidden={!viewFront}
        className="flex min-h-0 flex-1 flex-col"
      >
        {viewPane}
      </div>
      <div
        ref={setStage}
        hidden={tiled === null ? shownTab === undefined || covered : tiles.length === 0}
        className={tiled === null ? "min-h-0 flex-1" : "relative min-h-0 flex-1"}
      >
        {byOpening.map((tab) => {
          const index = tileAt.get(tab.key);
          const tile = index === undefined ? undefined : ordered[index];
          const rect = rects.get(tab.key);
          const held =
            rect === undefined || cell === undefined ? undefined : heldSize(rect, cell, tileChrome);
          const compact = held !== undefined && !drawsAgent(held);
          const shown = tiled === null ? tab.key === active && !covered : rect !== undefined;
          const focused = tab.key === active && shown;
          return (
            <div
              key={tab.key}
              role={tile === undefined ? "tabpanel" : "group"}
              id={sessionPanelId(tab.key)}
              aria-labelledby={tile === undefined ? sessionTabId(tab.key) : undefined}
              aria-label={tile === undefined ? undefined : tileName(tile, tiled?.named)}
              aria-current={tile !== undefined && focused ? "true" : undefined}
              data-testid={tile === undefined ? undefined : `tile-${tile.testKey}`}
              data-state={tile?.tab.status}
              hidden={!shown}
              onPointerDownCapture={
                tile === undefined || (focused && sessions.activeOf(tile.ref) === tab.key)
                  ? undefined
                  : chooseTile(tile)
              }
              onFocusCapture={tile === undefined || focused ? undefined : chooseTile(tile)}
              style={
                rect === undefined
                  ? undefined
                  : {
                      position: "absolute",
                      left: tileGap + rect.x,
                      top: tileGap + rect.y,
                      width: rect.width,
                      height: rect.height,
                    }
              }
              className={
                tile === undefined
                  ? "flex h-full flex-col"
                  : `group/tile flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[8px] border ${focused ? "border-accent shadow-[0_0_0_1px_var(--accent)]" : tab.status === "needs-you" ? "border-signal" : "border-line"}`
              }
            >
              {tile !== undefined && index !== undefined && (
                <TileHeader
                  tile={tile}
                  index={index}
                  repo={tiled?.named === true ? tile.repo : undefined}
                  size={
                    resizing && held !== undefined
                      ? `${String(held.columns)}×${String(held.rows)}`
                      : undefined
                  }
                  onDragStart={filledKey === undefined ? startDrag(tile.tab.key) : undefined}
                  onTakeOff={
                    filledKey === undefined
                      ? () => {
                          tiled?.onTakeOff(tile);
                        }
                      : undefined
                  }
                />
              )}
              {compact && tile !== undefined && (
                <CompactState tile={tile} repo={tile.repo} focused={focused} />
              )}
              <div hidden={compact} className="flex min-h-0 flex-1 flex-col">
                {tab.detached && shown && connected >= tabLimit && (
                  <p role="status" className="p-4 text-[13px] text-dim">
                    {tabLimitSentence}
                  </p>
                )}
                {!tab.detached && (
                  <TerminalView
                    key={tab.terminalId}
                    terminalId={tab.terminalId}
                    program={tab.program}
                    agent={tab.agent}
                    agentName={tab.agentName}
                    workspace={tab.workspace}
                    resume={tab.resume}
                    firstMessage={tab.firstMessage}
                    note={stopSentence(tab)}
                    shown={shown && !compact}
                    focused={focused}
                    slot={card?.tab === tab.key ? card.slot : null}
                    onRestart={() => {
                      sessions.restart(tab.key);
                    }}
                    isAway={(!shown || isCovered) && card?.tab !== tab.key}
                    onReconnect={
                      tab.inCopy && !tab.over
                        ? () => {
                            sessions.reconnect(tab.key);
                          }
                        : undefined
                    }
                    onStarted={() => {
                      if (tab.agent === null) return;
                      setMissing([]);
                      if (tab.program === "claude") setClaudeMissing(false);
                      if (tab.chosen) onAgentUsed(tab.agent);
                    }}
                    onRefused={() => {
                      sessions.refused(tab.terminalId);
                    }}
                    onTitle={(title) => {
                      sessions.retitle(tab.terminalId, title);
                    }}
                    onMissing={(sentence) => {
                      if (tab.agent !== null) {
                        const found = { agent: tab.agent, sentence, workspace: tab.workspace };
                        setMissing((current) => [
                          found,
                          ...current.filter((one) => one.agent !== found.agent),
                        ]);
                      }
                      if (tab.program === "claude") setClaudeMissing(true);
                      if (sessions.tabsOf(tab.workspace).length > 1) notify(sentence, "error");
                      sessions.close(tab.key);
                    }}
                    onAskLink={onAskLink}
                    onAskPaste={onAskPaste}
                    onFocusTarget={offerTarget}
                    notify={notify}
                  />
                )}
              </div>
            </div>
          );
        })}
        {board !== undefined && inner !== undefined && filledKey === undefined && (
          <BoardDividers
            rects={dividerRects(board.layout, inner)}
            board={board.layout}
            area={inner}
            offset={tileGap}
            onChange={board.change}
            onDragging={setResizing}
          />
        )}
        {drag !== null && !boardStrip && stripPlace !== undefined && placed.includes(drag.key) && (
          <EmptyStrip box={stripPlace} offset={tileGap} />
        )}
        {drag?.drop !== undefined && board !== undefined && inner !== undefined && (
          <BoardDrop
            drop={drag.drop}
            strip={stripPlace}
            board={board.layout}
            dragged={drag.key}
            area={inner}
            offset={tileGap}
            nameOf={nameOf}
          />
        )}
        {board?.laidOut === true && placed.length === 0 && tiles.length > 0 && (
          <p
            style={{ right: stripWidth + 2 * tileGap }}
            className="absolute inset-y-0 left-0 m-auto h-fit px-8 text-center text-[13px] text-fg2"
          >
            Every agent session waits in the strip. Pick one to put it on the board.
          </p>
        )}
        {boardStrip && tiled !== null && (
          <BoardStrip
            order={strip}
            first={placed.length}
            named={tiled.named}
            onFocus={tiled.onFocus}
            onPutAllOn={board.putAllOn}
            onDragStart={startDrag}
          />
        )}
      </div>
    </div>
  );
}
