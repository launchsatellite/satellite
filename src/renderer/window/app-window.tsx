import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type CloudAct,
  type CloudCopyView,
  type CloudSize,
  interfaceLimits,
  type AgentKey,
  type CustomAgent,
  type ChangesView as ChangesShown,
  type InterfaceState,
  type ProjectView,
  type ThemeChoice,
  type WindowFrame,
  type WorkspaceKey,
  type WorkspaceRef,
  type WorkspaceView,
} from "../../shared/bridge-contract.ts";
import type { ViewContext } from "../../shared/extensions/view-messages.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import { branchIsCalm, changeTotals, hasChanges } from "../changes/change-totals.ts";
import { ChangesSummary, changeCount } from "../changes/changes-summary.tsx";
import { ChangesView } from "../changes/changes-view.tsx";
import { CommitsPanel, CommitsSummary, commitCount } from "../changes/commits-panel.tsx";
import { DiffPane } from "../changes/diff-pane.tsx";
import { sideOnly } from "../changes/file-diff.tsx";
import { isWhole } from "../changes/change-words.ts";
import { isUnopened } from "../changes/opened-files.ts";
import { changesPlace, filesOf, useChanges, workspacePlace } from "../changes/use-changes.ts";
import { useOpenDiffs } from "../changes/use-open-diffs.ts";
import { usePaneNotes } from "../changes/use-pane-notes.ts";
import { useReview, useVisit } from "../changes/use-review.ts";
import { useReviewNotes } from "../changes/use-review-notes.ts";
import { FilesView } from "../files/files-view.tsx";
import { createCommandRegistry, type Command } from "../commands/command-registry.ts";
import { CommandButton, CommandsProvider } from "../commands/commands-context.tsx";
import { GuideLayer } from "../guide/guide-layer.tsx";
import {
  guideClosedSentence,
  guideWaitsForToolsSentence,
  guideWaitsSentence,
} from "../guide/guide-steps.ts";
import { useGuide } from "../guide/use-guide.ts";
import { InboxPage, inboxCount } from "../inbox/inbox-page.tsx";
import {
  dismissKey,
  doneTargets,
  inboxReasons,
  inboxRows,
  nextInboxTarget,
  noticeTarget,
  type InboxReason,
  type InboxTarget,
} from "../inbox/inbox.ts";
import type { ShownFile } from "../files/files-view.tsx";
import { useFileSearch } from "../files/use-file-search.ts";
import { useFileTabs } from "../files/use-file-tabs.ts";
import { forgetTrees } from "../files/tree-memory.ts";
import { RunningPanel, RunningSummary } from "../processes/running-panel.tsx";
import { portLinkSentence } from "../processes/process-words.ts";
import { useProcesses } from "../processes/use-processes.ts";
import { Palette, type PaletteMode, type SwitcherItem } from "../palette/palette.tsx";
import { PasteDialog } from "../terminal/paste-dialog.tsx";
import { focusColumn } from "./focus-column.ts";
import { folderDropLabel, useFolderDrop } from "../projects/folder-drop.ts";
import { Sidebar } from "../projects/sidebar.tsx";
import { DeckPlate } from "../deck/deck-plate.tsx";
import { placesOf, placesWords } from "../deck/deck-view.ts";
import { useDeck } from "../deck/use-deck.ts";
import { deckCopyRef, deckId, deckName, deckRef, isDeck, isDeckCopy } from "../../shared/deck.ts";
import { linkSentence } from "../pull-request/pull-request-words.ts";
import { ReadySummary, ReadyView } from "../pull-request/ready-view.tsx";
import {
  foundOf,
  usePullRequests,
  type PullRequestEntry,
} from "../pull-request/use-pull-requests.ts";
import { profileLimits } from "../../shared/profiles.ts";
import { repeatedNames, shownParent, shownProject } from "../../shared/project-names.ts";
import { curatedThemes } from "../../shared/themes/curated-themes.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { useProjects, workspaceLabel } from "../projects/use-projects.ts";
import { holderOf, workspaceGroups } from "../projects/workspace-groups.ts";
import { uncommittedWords } from "../projects/worktree-words.ts";
import { WorktreesPanel, WorktreesSummary } from "../projects/worktrees-panel.tsx";
import { nextStep, pullRequestFacts, type NextStepKind } from "../projects/next-step.ts";
import { LooksProvider } from "../looks/project-looks.tsx";
import { ProfilePage } from "../profiles/profile-page.tsx";
import { ProjectProfile } from "../profiles/project-profile.tsx";
import { ProfilesProvider, useProfileList } from "../profiles/use-profiles.tsx";
import { ProjectSettings } from "../projects/project-settings.tsx";
import { RemoveProjectDialog } from "../projects/remove-project-dialog.tsx";
import { runningHere } from "../projects/running-here.ts";
import { WorkspaceHeader } from "../projects/workspace-header.tsx";
import { CopyReadout, TuckedCard } from "../cloud/tucked-card.tsx";
import { DeckTile } from "../ui/deck-tile.tsx";
import { DeckHeader } from "../deck/deck-header.tsx";
import { agentList, type AgentItem } from "../sessions/agent-list.ts";
import { AgentsPage } from "../sessions/agents-page.tsx";
import { focusSession } from "../sessions/focus-session.ts";
import { CloseSessionDialog } from "../sessions/close-session-dialog.tsx";
import { closingPlace } from "../sessions/closing-place.ts";
import { LinkDialog } from "../sessions/link-dialog.tsx";
import { SessionsPane } from "../sessions/sessions-pane.tsx";
import { AnswerCard, type CardSlot } from "../answer-card/answer-card.tsx";
import { cardTurn } from "../answer-card/card-queue.ts";
import { useCloseSession } from "../sessions/use-close-session.ts";
import { agentChoices, agentIn, choiceOf, choicesIn } from "../agents/agent-choices.ts";
import { AgentsProvider, OfferedAgentsProvider } from "../agents/agents-context.tsx";
import {
  isRunning,
  tabLimit,
  tabLimitSentence,
  liveIn,
  turnEnded,
  useSessions,
} from "../sessions/use-sessions.ts";
import { SettingsPage } from "../settings/settings-page.tsx";
import { UpdateMark } from "../updates/update-mark.tsx";
import { readyVersion, useUpdates } from "../updates/use-updates.ts";
import {
  afterUpdate,
  releasePage,
  seeWhatChanged,
  updatedSentence,
} from "../updates/what-changed.ts";
import { ToolCheckCard } from "../setup/tool-check.tsx";
import { DropTarget } from "../ui/file-drop.tsx";
import { showTheme } from "../ui/shown-theme.ts";
import { Toast, type Notify } from "../ui/toast.tsx";
import { afterDismiss, withToast, type QueuedToast } from "./toast-queue.ts";
import { ArchiveDialog } from "../workspaces/archive-dialog.tsx";
import {
  ArchiveMergedDialog,
  type ArchivedWorkspace,
  type MergedWorkspace,
} from "../workspaces/archive-merged-dialog.tsx";
import { AddCloudCopyPage } from "../cloud/add-cloud-copy.tsx";
import { useCloud } from "../cloud/use-cloud.ts";
import { CloudHeader, CloudWaiting } from "../cloud/cloud-centre.tsx";
import { CopySettings, CopySettingsPage } from "../cloud/copy-settings.tsx";
import { CloudPanel, CloudSummary } from "../cloud/cloud-panel.tsx";
import { isOpen, isPro, type CopyAct } from "../cloud/cloud-words.ts";
import { CloudActDialog } from "../cloud/cloud-act-dialog.tsx";
import { cloudPlace, stillReads } from "../cloud/cloud-places.ts";
import { useCloudPlaces } from "../cloud/use-cloud-places.ts";
import { NewWorkspacePage } from "../workspaces/new-workspace-page.tsx";
import { forgetDraft } from "../workspaces/request-drafts.ts";
import type { PanelView } from "../rail/panel.tsx";
import { Rail } from "../rail/rail.tsx";
import { workspaceTab } from "../rail/rail-tabs.tsx";
import { ExtensionSlot } from "../extensions/extension-frame.tsx";
import { useFrameHost } from "../extensions/frame-host.ts";
import { useInstalledViews, useWatchedViews, viewKey } from "../extensions/use-installed-views.ts";
import { openByDefault, panelHeaderId, type PanelId } from "../rail/rail-panels.ts";
import { useRailPanels } from "../rail/use-rail-panels.ts";
import {
  BoardHeader,
  focusedTile,
  placeOrder,
  repoTiles,
  sameRef,
  tileCommand,
  tileName,
  type AgentsView,
  type BoardTiles,
  type RepoTile,
} from "../board/board-tiles.tsx";
import { AgentsFilter } from "../sessions/agents-filter.tsx";
import { boardKeys } from "../board/board-layout.ts";
import { useBoard } from "../board/use-board.ts";
import { withUniqueTestIds } from "../ui/unique-test-ids.ts";
import type { CentreFiles } from "../sessions/session-tabs.tsx";
import { ColumnDivider } from "./column-divider.tsx";
import { fitColumns, railFoldsBelow, reachableColumns, type RailShape } from "./columns.ts";
import { FolderMissing } from "./empty-states.tsx";
import { useInterfaceState } from "./interface-state.ts";
import { StartPage } from "./start-page.tsx";
import { TopRow, useWindowFrame } from "./top-row.tsx";
import { zoomCommands } from "./zoom-commands.ts";

type CommandSpec = Omit<Command, "run"> & { run: () => void | Promise<void> };
type Shown =
  | { kind: "settings"; section?: string }
  | { kind: "profile"; id: string | null; key: string }
  | { kind: "agents" }
  | { kind: "inbox" }
  | { kind: "repo"; projectId: string; section?: string }
  | { kind: "new-workspace"; projectId: string }
  | { kind: "cloud-copy"; projectId: string }
  | { kind: "copy-settings"; copyId: string };

const onlyCloud: ReadonlySet<PanelId> = new Set(["cloud"]);
interface AskedAct {
  id: string;
  act: CloudAct;
  madeAt: number | null;
  since: number;
  returnFocusTo: string;
}
interface AppWindowProps {
  initial: InterfaceState;
  frame: WindowFrame | null;
  agents: readonly CustomAgent[];
  notices: readonly string[];
}

const commandFailure = "Satellite couldn't finish that. Try again.";
const terminalLinkSentence =
  "The text in the terminal points to this address. Check it before you open it.";
const notificationsOff = "Notifications are off. The sidebar still shows what needs you.";
const notificationsOn = "Notifications are on for every workspace that needs you.";
const noCopies: readonly CloudCopyView[] = [];
const release = releasePage(satelliteVersion);
const answerCardsOff = "Answer cards are off. Inbox still shows what needs you.";
const answerCardsOn =
  "Answer cards are on. An agent you can't see shows at the bottom right when it needs you.";
const sidebarId = "sidebar";
const keepPage = new Set<string>([
  "palette.commands",
  "palette.switcher",
  "agents.show",
  "inbox.show",
  "project.agents",
  "settings.show",
  "workspace.new",
  "project.add",
  "project.remove",
  "project.pin",
  "focus.sidebar",
  "sidebar.toggle",
  "rail.toggle",
  "notifications.on",
  "notifications.off",
  "answer-cards.on",
  "answer-cards.off",
  "updates.restart",
  "updates.changes",
  "theme.system",
  "theme.light",
  "theme.dark",
  ...curatedThemes.map(({ id }) => `theme.${id}`),
]);
const needsYouBehind = "A workspace needs you. Inbox lists it once you are back.";

function firstVisible(selectors: readonly string[]): HTMLElement | undefined {
  for (const selector of selectors) {
    const found = [...document.querySelectorAll<HTMLElement>(selector)].find((element) =>
      element.checkVisibility(),
    );
    if (found !== undefined) return found;
  }
  return undefined;
}

function forgotSentence(name: string, workspaces: number, worktrees: string | undefined): string {
  if (workspaces === 0) return `Satellite removed ${name}. Its folder is untouched.`;
  const counted = workspaces === 1 ? "1 workspace" : `${String(workspaces)} workspaces`;
  const kept =
    worktrees === undefined
      ? "Every folder stays where it is."
      : workspaces === 1
        ? `The workspace's folder stays in ${worktrees} in the Satellite home.`
        : `The workspaces' folders stay in ${worktrees} in the Satellite home.`;
  return `Satellite removed ${name} and its ${counted}. ${kept}`;
}

function archivedSentence(name: string, branch: string | null, leftover: string | null): string {
  if (leftover !== null) {
    return `Satellite archived ${name}, but some files couldn't be deleted and stayed in ${leftover} in the Satellite home.`;
  }
  return branch === null
    ? `Satellite archived ${name}.`
    : `Satellite archived ${name}. The branch ${branch} stays.`;
}

function mergedOn(entry: PullRequestEntry | undefined, workspace: WorkspaceView): boolean {
  return foundOf(entry)?.state === "merged" && entry?.branch === workspace.branch;
}

function archivedMergedSentence(archived: readonly ArchivedWorkspace[], failed: number): string {
  const [only] = archived;
  if (only !== undefined && archived.length === 1 && failed === 0) {
    return archivedSentence(String(only.workspace.name), only.workspace.branch, only.leftover);
  }
  const leftovers = archived.flatMap(({ leftover }) => (leftover === null ? [] : [leftover]));
  const counted =
    failed === 0
      ? `${String(archived.length)} workspaces`
      : `${String(archived.length)} of ${String(archived.length + failed)} workspaces`;
  const rest = failed === 0 ? "" : ", the dialog says why the rest stayed";
  return leftovers.length > 0
    ? `Satellite archived ${counted}${rest}, but some files couldn't be deleted and stayed in ${leftovers.join(", ")} in the Satellite home.`
    : `Satellite archived ${counted}${rest}, and their branches stay.`;
}

function guarded(
  specs: readonly CommandSpec[],
  notify: Notify,
  modal: boolean,
  leavePage: () => void,
): Command[] {
  const fail = (error: unknown) => {
    console.error("A command failed", error);
    notify(commandFailure, "error");
  };
  return specs.map((spec) => ({
    ...spec,
    available: spec.available && !modal,
    run: () => {
      if (!keepPage.has(spec.id)) leavePage();
      try {
        void Promise.resolve(spec.run()).catch(fail);
      } catch (error) {
        fail(error);
      }
    },
  }));
}

function viewLinkSentence(title: string): string {
  return `${visibleText(title)} asks to open this address in your browser.`;
}

function contextOf(
  project: ProjectView | undefined,
  workspace: WorkspaceView | undefined,
): ViewContext {
  if (project === undefined) return { project: null, workspace: null };
  return {
    project: { id: project.id, name: project.name, folder: project.folder },
    workspace:
      workspace === undefined
        ? null
        : {
            name: workspace.name ?? workspaceLabel(project, workspace),
            folder: workspace.folder,
            branch: workspace.branch,
          },
  };
}

export function AppWindow({ initial, frame, agents: saved, notices }: AppWindowProps) {
  const shownFrame = useWindowFrame(frame);
  const [toasts, setToasts] = useState<QueuedToast[]>(() =>
    notices.reduce<QueuedToast[]>(
      (queue, message) => withToast(queue, message, "notice", Date.now()),
      [],
    ),
  );
  const notify = useCallback<Notify>((message, tone, action) => {
    setToasts((queue) => withToast(queue, message, tone, Date.now(), action));
  }, []);
  const dismissToast = useCallback(() => {
    setToasts((queue) => afterDismiss(queue, Date.now()));
  }, []);
  const toast = toasts[0];
  const reviewNotes = useReviewNotes();
  const { state, update } = useInterfaceState(initial, notify);
  const updates = useUpdates();
  const updateReady = readyVersion(updates);
  const {
    projects: listed,
    add,
    drop,
    clone,
    remove,
    move,
    upsertWorkspace,
    dropWorkspace,
    refresh,
  } = useProjects(notify);
  const pinned = useMemo(() => new Set(state.pinned), [state.pinned]);
  const projects = useMemo(
    () =>
      listed && [
        ...listed.filter(({ id }) => pinned.has(id)),
        ...listed.filter(({ id }) => !pinned.has(id)),
      ],
    [listed, pinned],
  );
  const [focusProjectId, setFocusProjectId] = useState<string>();
  const pin = useCallback(
    (projectId: string, on: boolean) => {
      const known = new Set(listed?.map(({ id }) => id));
      const active = document.activeElement;
      const followsFocus =
        active === null ||
        active === document.body ||
        active.closest("[aria-label='Sidebar'] nav, [role='menu']") !== null;
      setFocusProjectId(followsFocus ? projectId : undefined);
      update((current) => {
        const others = current.pinned.filter((id) => id !== projectId && known.has(id));
        return { ...current, pinned: on ? [...others, projectId] : others };
      }, true);
    },
    [listed, update],
  );
  const moveProject = useCallback(
    (projectId: string, before: string | null, on: boolean) => {
      if (pinned.has(projectId) !== on) pin(projectId, on);
      if (before !== null) {
        move(projectId, before);
        return;
      }
      const others = listed?.filter(({ id }) => id !== projectId) ?? [];
      const last = others.findLastIndex(({ id }) => pinned.has(id) === on);
      if (last !== -1) move(projectId, others[last + 1]?.id ?? null);
    },
    [listed, pinned, pin, move],
  );
  const { deck, open: openDeck, reveal: revealDeck } = useDeck(notify);
  const cloudNow = useCloud();
  const cloud = cloudNow ?? null;
  const cloudPlaces = useCloudPlaces(cloud, projects);
  const { copyOf, projectOf, alone, signedOut, learn } = cloudPlaces;
  const places = useMemo(
    () => placesOf(projects, deck)?.concat(cloudPlaces.places),
    [projects, deck, cloudPlaces],
  );
  const [cloudFront, setCloudFront] = useState<ReadonlySet<string>>(new Set());
  const profileList = useProfileList(projects, notify);
  const [customAgents, setCustomAgents] = useState(saved);
  const choices = useMemo(() => agentChoices(customAgents), [customAgents]);
  const lastAgent = choiceOf(choices, state.agent);
  const sessions = useSessions(notify, choices, cloud?.copies.list ?? noCopies);
  const {
    open: openSession,
    openTerminal,
    activate: activateSession,
    forgetWorkspace,
    forgetGone,
    forgetProject,
    restartProject,
  } = sessions;
  const closing = useCloseSession(sessions);
  const askToCloseSession = closing.ask;
  const [openPage, setPage] = useState<Shown | null>(null);
  const [landed, setLanded] = useState(0);
  const pageRepo =
    openPage?.kind === "repo" ? projects?.find(({ id }) => id === openPage.projectId) : undefined;
  const pageSection = openPage?.kind === "repo" ? openPage.section : undefined;
  const pageAlone =
    openPage?.kind === "copy-settings" && !signedOut ? alone.get(openPage.copyId) : undefined;
  const pageCopy = signedOut ? undefined : pageRepo && copyOf.get(pageRepo.id);
  const cloudProject =
    openPage?.kind === "cloud-copy"
      ? projects?.find(({ id }) => id === openPage.projectId)
      : undefined;
  const gone =
    (openPage?.kind === "repo" && pageRepo === undefined) ||
    (openPage?.kind === "cloud-copy" && (cloudProject === undefined || cloud === null));
  const page = gone ? null : openPage;
  if (openPage?.kind === "new-workspace" && projects?.length === 0) setPage(null);
  if (openPage?.kind === "copy-settings" && pageAlone === undefined) {
    const paired = signedOut ? undefined : projectOf(openPage.copyId);
    if (paired === undefined) {
      setPage(null);
      setLanded((count) => count + 1);
    } else {
      setPage({ kind: "repo", projectId: paired, section: "project-cloud" });
    }
  }
  const addCloudCopy = useCallback((projectId: string) => {
    setPage({ kind: "cloud-copy", projectId });
  }, []);
  const connectCloud = signedOut
    ? () => {
        setPage({ kind: "settings", section: "settings-cloud" });
      }
    : undefined;
  const [creating, setCreating] = useState(false);
  const [archiving, setArchiving] = useState<{
    project: ProjectView;
    workspace: WorkspaceView;
  } | null>(null);
  const [archivingMerged, setArchivingMerged] = useState<readonly MergedWorkspace[] | null>(null);
  const [removing, setRemoving] = useState<{
    projectId: string;
    name: string;
    worktrees: string | undefined;
    sessions: number;
    processes: number;
  } | null>(null);
  const [asking, setAsking] = useState<{
    address: string;
    description: string;
    returnFocusTo?: readonly string[];
    onCancel?: () => void;
  } | null>(null);
  const askTerminalLink = useCallback((address: string) => {
    setAsking({ address, description: terminalLinkSentence });
  }, []);
  const [pasting, setPasting] = useState<{ text: string; paste: () => void } | null>(null);
  const askPaste = useCallback((text: string, paste: () => void) => {
    setPasting({ text, paste });
  }, []);
  const closePaste = useCallback(() => {
    setPasting(null);
  }, []);
  const askPullRequestLink = useCallback((address: string) => {
    setAsking({ address, description: linkSentence });
  }, []);
  const closeLink = useCallback(() => {
    setAsking(null);
  }, []);
  const closePage = useCallback(() => {
    setPage(null);
  }, []);
  const showProfiles = useCallback(() => {
    setPage({ kind: "settings", section: "settings-profiles" });
  }, []);
  const openProfile = useCallback((id: string | null) => {
    setPage({ kind: "profile", id, key: crypto.randomUUID() });
  }, []);
  const askAboutLink = useCallback((address: string, description: string) => {
    setAsking({ address, description });
  }, []);
  const updateRecorded = useRef(false);
  const seeChanges = useRef<() => boolean>(() => false);
  useEffect(() => {
    void invoke("updates.state", {}).then((answer) => {
      if (updateRecorded.current || !answer.ok || answer.value.phase === "unavailable") return;
      updateRecorded.current = true;
      const { record, announce } = afterUpdate(initial.seenVersion, satelliteVersion);
      if (record) update((current) => ({ ...current, seenVersion: satelliteVersion }), true);
      if (!announce || release === null) return;
      notify(updatedSentence(satelliteVersion), "notice", {
        label: seeWhatChanged,
        run: () => seeChanges.current(),
      });
    });
  }, [initial.seenVersion, update, notify]);
  const windowRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const centreRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => window.innerWidth);
  const [railUnfolded, setRailUnfolded] = useState(false);
  const [boardView, setBoardView] = useState<{ filled: boolean } | null>(null);
  const [agentsView, setAgentsView] = useState<AgentsView>("list");
  const [filter, setFilter] = useState<readonly string[]>([]);
  const filterNow = useRef(filter);
  useLayoutEffect(() => {
    filterNow.current = filter;
  }, [filter]);
  const chosen = useMemo(
    () => filter.filter((id) => places?.some((project) => project.id === id) === true),
    [filter, places],
  );
  const changeFilter = useCallback(
    (next: readonly string[] | ((current: readonly string[]) => readonly string[])) => {
      setFilter(next);
      setBoardView((shown) => (shown === null ? null : { filled: false }));
    },
    [],
  );
  const onlyProject =
    chosen.length === 1 ? projects?.find((project) => project.id === chosen[0]) : undefined;
  const onlyPlace =
    chosen.length === 1 ? places?.find((project) => project.id === chosen[0]) : undefined;
  const boardShown = boardView !== null && projects !== undefined;
  const tiled = boardShown;
  useLayoutEffect(() => {
    showTheme(state.theme);
  }, [state.theme]);
  useEffect(() => {
    const element = windowRef.current;
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry === undefined) return;
      setWidth(entry.contentRect.width);
      if (entry.contentRect.width >= railFoldsBelow) setRailUnfolded(false);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  const everyTile = useMemo(
    () =>
      withUniqueTestIds(
        (places ?? [])
          .flatMap((project) => repoTiles(project, sessions))
          .map((tile) => ({ ...tile, testId: `${tile.repo}-${tile.testKey}` })),
      ).map(({ testId, ...tile }) => ({ ...tile, testKey: testId })),
    [places, sessions],
  );
  const filteredTiles = useMemo(
    () =>
      chosen.length === 0
        ? everyTile
        : everyTile.filter((tile) => chosen.includes(tile.ref.projectId)),
    [everyTile, chosen],
  );
  const filteredKeys = useMemo(() => filteredTiles.map((tile) => tile.tab.key), [filteredTiles]);
  const board = useBoard(filteredKeys, chosen.toSorted().join("\n"), boardShown);
  const placed = boardShown ? boardKeys(board.layout) : null;
  const tiles = useMemo(
    () => (boardShown ? placeOrder(filteredTiles, board.layout) : []),
    [boardShown, filteredTiles, board.layout],
  );
  const tileHere = focusedTile(
    placed === null ? tiles : tiles.filter((tile) => placed.includes(tile.tab.key)),
    sessions,
    state.selected,
  );
  const selection = !tiled ? state.selected : (tileHere?.ref ?? null);
  useEffect(() => {
    if (tileHere === undefined || sameRef(state.selected, tileHere.ref)) return;
    update((current) => ({ ...current, selected: tileHere.ref }), true);
  }, [tileHere, state.selected, update]);
  const selectedId = selection?.projectId;
  const selectedKey = selection?.workspace;
  const deckHere = selectedId !== undefined && isDeck(selectedId);
  const roomHere = deckHere || (selectedId !== undefined && isDeckCopy(selectedId));
  const deckWaits = deckHere && deck === undefined;
  const cloudWaits = stillReads(cloudNow);
  const copyHere = selectedId === undefined ? undefined : cloudPlaces.copies.get(selectedId);
  const agentsHeld = copyHere?.agents;
  const choicesHere = useMemo(() => choicesIn(choices, agentsHeld), [choices, agentsHeld]);
  const agentHere = useMemo(() => agentIn(choicesHere, lastAgent), [choicesHere, lastAgent]);
  useEffect(() => {
    if (!deckWaits) return;
    void openDeck().then((opened) => {
      if (opened) return;
      update(
        (current) =>
          current.selected !== null && isDeck(current.selected.projectId)
            ? { ...current, selected: null }
            : current,
        true,
      );
    });
  }, [deckWaits, openDeck, update]);
  useEffect(() => {
    if (places === undefined || selectedId === undefined || deckWaits) return;
    const project = places.find((listed) => listed.id === selectedId);
    if (project === undefined) {
      if (cloudWaits) return;
      update((current) => ({ ...current, selected: null }), true);
      return;
    }
    if (project.workspaces.some((workspace) => workspace.key === selectedKey)) return;
    update(
      (current) => ({ ...current, selected: { projectId: project.id, workspace: "main" } }),
      true,
    );
  }, [places, selectedId, selectedKey, deckWaits, cloudWaits, update]);
  const allSessions = sessions.all;
  const openAgents = sessions.agents;
  const runningIn = useCallback(
    (projectId: string) =>
      allSessions.filter((tab) => tab.workspace.projectId === projectId && isRunning(tab)).length,
    [allSessions],
  );
  const refreshProfiles = profileList.refresh;
  const switchProfile = useCallback(
    async (projectId: string, profileId: string | null) => {
      const result = await invoke("profiles.use", { projectId, profileId });
      if (result.ok) restartProject(projectId);
      await refreshProfiles();
      return result.ok ? null : result.error.message;
    },
    [restartProject, refreshProfiles],
  );
  const restartProjects = useCallback(
    (projectIds: readonly string[]) => {
      for (const projectId of projectIds) restartProject(projectId);
    },
    [restartProject],
  );
  const listedNames = useRef(new Map<string, string | null>());
  useEffect(() => {
    if (projects === undefined) return;
    const listed = new Map(
      projects.flatMap((project) =>
        project.workspaces.map((workspace) => [`${project.id}/${workspace.key}`, workspace.name]),
      ),
    );
    const gone = new Map<string, { ref: WorkspaceRef; name: string | null }>();
    for (const { workspace, inCopy } of allSessions) {
      if (inCopy) continue;
      const place = `${workspace.projectId}/${workspace.workspace}`;
      if (listed.has(place) || isDeck(workspace.projectId)) continue;
      const projectListed = projects.some((project) => project.id === workspace.projectId);
      const name = projectListed ? (listedNames.current.get(place) ?? null) : null;
      gone.set(place, { ref: workspace, name });
    }
    listedNames.current = listed;
    if (gone.size > 0) forgetGone([...gone.values()]);
  }, [projects, allSessions, forgetGone]);
  const guideFacts = useMemo(
    () => ({
      workspaces: (projects ?? []).reduce(
        (count, project) =>
          count + project.workspaces.filter((workspace) => workspace.key !== "main").length,
        0,
      ),
      sessions: openAgents.length,
    }),
    [projects, openAgents],
  );
  const guideListed = projects !== undefined && projects.length > 0;
  const markGuideSeen = useCallback(() => {
    update((current) => ({ ...current, guideSeen: true }), true);
  }, [update]);
  const guide = useGuide({
    seen: state.guideSeen,
    listed: guideListed,
    facts: guideFacts,
    onSeen: markGuideSeen,
    notify,
  });
  const openGuide = guide.show;
  const showGuide = useCallback(() => {
    setToasts((queue) => queue.filter((queued) => queued.message !== guideClosedSentence));
    openGuide();
  }, [openGuide]);
  const sidebarShown = state.sidebar === "shown";
  const [toggleFocus, focusAfterToggle] = useState<{ target: string }>();
  useEffect(() => {
    if (toggleFocus === undefined) return;
    document.querySelector<HTMLElement>(`[data-testid='${toggleFocus.target}']`)?.focus();
  }, [toggleFocus]);
  const showSidebar = useCallback(() => {
    if (!sidebarShown) update((current) => ({ ...current, sidebar: "shown" }), true);
  }, [sidebarShown, update]);
  const narrow = width < railFoldsBelow;
  const railFolds = narrow || tiled;
  const nothingOpen = selection === null && !tiled;
  const railShape: RailShape =
    nothingOpen || state.rail === "hidden"
      ? "hidden"
      : railFolds && !railUnfolded
        ? "folded"
        : "open";
  const railOpen = railShape === "open";
  const columns = fitColumns(state.columns, width, sidebarShown, railShape);
  const reachable = reachableColumns(columns, width, railShape);
  const showRail = useCallback(() => {
    if (railShape !== "open" && railFolds) setRailUnfolded(true);
    if (railShape === "hidden") update((current) => ({ ...current, rail: "shown" }), true);
  }, [railShape, railFolds, update]);
  const [palette, setPalette] = useState<PaletteMode | null>(null);
  const [checking, setChecking] = useState(false);
  const installedViews = useInstalledViews();
  const railViews = useMemo(
    () => installedViews.filter((view) => view.place === "rail"),
    [installedViews],
  );
  const tabViews = useMemo(
    () => installedViews.filter((view) => view.place === "tab"),
    [installedViews],
  );
  const railTabKey =
    state.railTab === null ? null : viewKey(state.railTab.extensionId, state.railTab.viewId);
  const railView = railViews.find((view) => view.key === railTabKey);
  const showRailTab = useCallback(
    (key: string) => {
      const view = railViews.find((each) => each.key === key);
      update(
        (current) =>
          view === undefined && current.railTab === null
            ? current
            : {
                ...current,
                railTab:
                  view === undefined
                    ? null
                    : { extensionId: view.extensionId, viewId: view.viewId },
              },
        true,
      );
    },
    [railViews, update],
  );
  const [viewReloads, setViewReloads] = useState<ReadonlyMap<string, number>>(new Map());
  const reloadView = useCallback((key: string) => {
    setViewReloads((current) => new Map(current).set(key, (current.get(key) ?? 0) + 1));
  }, []);
  const guideUnplaced = useCallback(() => {
    notify(checking ? guideWaitsForToolsSentence : guideWaitsSentence, "info");
  }, [notify, checking]);
  const closeCheck = useCallback(() => {
    setChecking(false);
    setLanded((count) => count + 1);
  }, []);
  const choose = useCallback(
    (ref: WorkspaceRef) => {
      const owner = projectOf(ref.projectId);
      setCloudFront((current) => {
        const next = new Set(current);
        if (owner === undefined) next.delete(ref.projectId);
        else next.add(owner);
        return next;
      });
      setChecking(false);
      setPage((shown) => (creating ? shown : null));
      update((current) => ({ ...current, selected: ref }), true);
    },
    [update, creating, projectOf],
  );
  const select = useCallback(
    (ref: WorkspaceRef) => {
      setBoardView(null);
      choose(ref);
    },
    [choose],
  );
  const cloudInFront = (projectId: string) => {
    const copy = copyOf.get(projectId);
    if (copy === undefined || selectedId === projectId) return false;
    return copy.id === selectedId || cloudFront.has(projectId);
  };
  const swapPlace = (projectId: string, toCloud: boolean) => {
    const copy = copyOf.get(projectId);
    if (copy !== undefined) select({ projectId: toCloud ? copy.id : projectId, workspace: "main" });
  };
  const [cloning, setCloning] = useState<{ id: string; name: string } | null>(null);
  const cloneCopy = (copy: CloudCopyView) => {
    const { repository } = copy;
    if (repository === null) return;
    setCloning({ id: copy.id, name: cloudPlace(copy).name });
    void clone(repository).then((cloned) => {
      setCloning(null);
      if (cloned === undefined) return;
      const { project, folder } = cloned;
      learn(project.id, repository);
      setCloudFront((current) => new Set(current).add(project.id));
      setLanded((count) => count + 1);
      notify(`Cloned ${project.name} into ${folder}.`, "info");
    });
  };
  const cancelClone = () => {
    void invoke("cloud.clone-cancel", {}).then((answer) => {
      if (!answer.ok) notify(answer.error.message, "error");
    });
  };
  const [askedAct, setAskedAct] = useState<AskedAct | null>(null);
  const foundCopy =
    askedAct === null || signedOut ? undefined : cloudPlaces.copies.get(askedAct.id);
  const isAsked = foundCopy?.madeAt === askedAct?.madeAt && foundCopy?.since === askedAct?.since;
  const askedCopy = isAsked ? foundCopy : undefined;
  if (askedAct !== null && askedCopy === undefined) setAskedAct(null);
  const actOn = (copy: CloudCopyView, act: CloudAct, size: CloudSize | null = null) => {
    setAskedAct(null);
    const { id, unpushed, madeAt, since } = copy;
    if (madeAt === null) return;
    void invoke("cloud.act", { copy: id, act, unpushed, size, madeAt, since }).then((answer) => {
      if (!answer.ok) notify(answer.error.message, "error");
    });
  };
  const keepCopy = ({ id, madeAt, since }: CloudCopyView) => {
    if (madeAt === null) return;
    void invoke("cloud.tune", { copy: id, keep: true, run: { madeAt, since } }).then((answer) => {
      if (!answer.ok) notify(answer.error.message, "error");
    });
  };
  const askAct = (copy: CloudCopyView, { act, asks }: CopyAct, returnFocusTo: string) => {
    if (asks) {
      setAskedAct({ id: copy.id, act, madeAt: copy.madeAt, since: copy.since, returnFocusTo });
    } else actOn(copy, act);
  };
  const showDeck = useCallback(() => {
    setPalette(null);
    void openDeck().then((opened) => {
      if (opened) select(deckRef);
    });
  }, [openDeck, select]);
  const deckCopy = copyOf.get(deckId);
  const deckCopyInFront = cloudInFront(deckId) ? deckCopy : undefined;
  const [deckPlace, otherDeck] =
    deckCopyInFront === undefined ? [deckRef, deckCopyRef] : [deckCopyRef, deckRef];
  const [addingDeck, setAddingDeck] = useState(false);
  const addDeckCopy = () => {
    if (connectCloud !== undefined) {
      connectCloud();
      return;
    }
    if (addingDeck) return;
    setAddingDeck(true);
    void invoke("cloud.add-deck", {}).then((answer) => {
      setAddingDeck(false);
      if (answer.ok) select(deckCopyRef);
      else notify(answer.error.message, "error");
    });
  };
  const focusedKey = tileHere?.tab.key;
  const bring = board.bring;
  const chooseTile = useCallback(
    (tile: RepoTile) => {
      if (boardShown) bring(tile.tab.key, focusedKey);
      choose(tile.ref);
      activateSession(tile.tab.key);
    },
    [choose, activateSession, boardShown, bring, focusedKey],
  );
  const focusTile = useCallback(
    (tile: RepoTile) => {
      setPalette(null);
      chooseTile(tile);
      focusSession(tile.tab.terminalId);
    },
    [chooseTile],
  );
  const takeOff = board.takeOff;
  const takeTileOff = useCallback(
    (tile: RepoTile) => {
      const next =
        tile.tab.key === focusedKey
          ? tiles.find((one) => one.tab.key !== tile.tab.key && placed?.includes(one.tab.key))
          : undefined;
      takeOff(tile.tab.key);
      if (next !== undefined) focusTile(next);
    },
    [focusedKey, tiles, placed, takeOff, focusTile],
  );
  const open = useCallback(
    (ref: WorkspaceRef | undefined) => {
      if (ref === undefined) return;
      setFocusProjectId(ref.projectId);
      select(ref);
    },
    [select],
  );
  const folderZone = useCallback((target: Node) => {
    if (sidebarRef.current?.contains(target) === true) return "sidebar";
    const centreColumn = centreRef.current;
    if (centreColumn?.contains(target) !== true) return null;
    if (target instanceof Element && target.closest("[data-answer-card]") !== null) return null;
    const panels = [...centreColumn.querySelectorAll("[id^='session-panel-']")];
    return panels.some((panel) => panel.checkVisibility()) ? null : "centre";
  }, []);
  const dropFolder = useCallback(
    (path: string) => {
      dismissToast();
      showSidebar();
      void drop(path).then(open);
    },
    [dismissToast, showSidebar, drop, open],
  );
  const folderOver = useFolderDrop({ zoneOf: folderZone, onFolder: dropFolder, notify });
  const showAgents = useCallback((view: AgentsView) => {
    setAgentsView(view);
    setChecking(false);
    if (view === "list") {
      setBoardView(null);
      setPage({ kind: "agents" });
      return;
    }
    setPage(null);
    setRailUnfolded(false);
    setBoardView((shown) => shown ?? { filled: false });
  }, []);
  const closeAgents = useCallback(() => {
    setPage((shown) => (shown?.kind === "agents" ? null : shown));
    setBoardView(null);
  }, []);
  const [boardAsked, askBoardFocus] = useState(0);
  const boardFocused = useRef<number | null>(null);
  const showProjectAgents = useCallback(
    (projectId: string) => {
      if (creating) return;
      setPalette(null);
      changeFilter([projectId]);
      askBoardFocus((count) => count + 1);
      showAgents(agentsView);
    },
    [creating, agentsView, showAgents, changeFilter],
  );
  useEffect(() => {
    if (!boardShown) {
      boardFocused.current = null;
      return;
    }
    if (boardFocused.current === boardAsked || !board.laidOut) return;
    boardFocused.current = boardAsked;
    if (tileHere !== undefined) focusSession(tileHere.tab.terminalId);
  }, [boardShown, board.laidOut, tileHere, boardAsked]);
  const selectedProject = places?.find((project) => project.id === selectedId);
  const selectedWorkspace = selectedProject?.workspaces.find(
    (workspace) => workspace.key === selectedKey,
  );
  const viewContext = useMemo(
    () => contextOf(copyHere === undefined ? selectedProject : undefined, selectedWorkspace),
    [copyHere, selectedProject, selectedWorkspace],
  );
  const askingNow = useRef(asking);
  useEffect(() => {
    askingNow.current = asking;
  });
  const askViewLink = useCallback((address: string, title: string, onCancel: () => void) => {
    if (askingNow.current !== null) return false;
    const next = { address, description: viewLinkSentence(title), onCancel };
    askingNow.current = next;
    setAsking(next);
    return true;
  }, []);
  const frameHost = useFrameHost({ onOpen: askViewLink });
  const removable =
    selectedWorkspace === undefined || deckHere || copyHere !== undefined
      ? undefined
      : selectedProject;
  const agentsOf = page?.kind === "agents" || boardShown ? onlyProject : undefined;
  const aboutRepo =
    openPage?.kind === "copy-settings" ? undefined : (pageRepo ?? agentsOf ?? removable);
  const aboutPinned = aboutRepo !== undefined && pinned.has(aboutRepo.id);
  const isPinned = removable !== undefined && pinned.has(removable.id);
  const removableGroup = projects?.filter(({ id }) => pinned.has(id) === isPinned) ?? [];
  const removableAt = removableGroup.findIndex(({ id }) => id === removable?.id);
  const above = removableGroup[removableAt - 1]?.id;
  const twoBelow =
    removableAt === -1 || removableGroup[removableAt + 1] === undefined
      ? undefined
      : (removableGroup[removableAt + 2]?.id ?? null);
  const workspaceHome = agentsOf ?? selectedProject;
  const homeId = workspaceHome && (projectOf(workspaceHome.id) ?? workspaceHome.id);
  const present = projects?.filter((project) => project.missing === null);
  const newWorkspaceIn = (present?.find(({ id }) => id === homeId) ?? present?.[0])?.id;
  const archivable =
    selectedProject?.missing === null &&
    selectedWorkspace !== undefined &&
    selectedWorkspace.key !== "main" &&
    !selectedWorkspace.outside
      ? selectedProject
      : undefined;
  const archivableWorkspace = archivable === undefined ? undefined : selectedWorkspace;
  const holderHere = useMemo(
    () =>
      selectedProject === undefined || selectedWorkspace === undefined
        ? undefined
        : holderOf(selectedProject.workspaces, selectedWorkspace),
    [selectedProject, selectedWorkspace],
  );
  const hereId = selectedProject?.id;
  const hereKey = selectedWorkspace?.key;
  const sessionHere = useMemo<WorkspaceRef | undefined>(
    () =>
      hereId === undefined || hereKey === undefined
        ? undefined
        : { projectId: hereId, workspace: hereKey },
    [hereId, hereKey],
  );
  const folderHere = selectedProject?.missing === null;
  const canStartHere = copyHere === undefined ? folderHere : isOpen(copyHere);
  const [pickedView, setPickedView] = useState<ChangesShown>("branch");
  const [noBase, setNoBase] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [diffInline, setDiffInline] = useState(false);
  const [diffNarrow, setDiffNarrow] = useState(true);
  const [fileHost, setFileHost] = useState<HTMLDivElement | null>(null);
  const [front, setFront] = useState<{ place: string; tab: "file" | "diff" | "view" } | null>(null);
  const [openViews, setOpenViews] = useState<
    ReadonlyMap<string, { keys: readonly string[]; active: string }>
  >(new Map());
  const [fileShown, setFileShown] = useState<ShownFile | null>(null);
  const changesHere =
    folderHere && !checking && (copyHere === undefined || isOpen(copyHere))
      ? (sessionHere ?? null)
      : null;
  const gitHere = roomHere ? null : changesHere;
  const viewsOpenable =
    sessionHere !== undefined && folderHere && !checking && copyHere === undefined;
  const shownHere = changesHere !== null;
  const hereText = changesHere === null ? null : workspacePlace(changesHere);
  const changesView: ChangesShown =
    pickedView === "branch" && hereText !== null && noBase.get(hereText) === false
      ? "uncommitted"
      : pickedView;
  const setChangesView = useCallback(
    (view: ChangesShown) => {
      if (view === "branch" && hereText !== null) {
        setNoBase((current) =>
          current.has(hereText) ? new Map(current).set(hereText, true) : current,
        );
      }
      setPickedView(view);
    },
    [hereText],
  );
  const mainHere = changesHere?.workspace === "main";
  const activeIn = tiled ? sessions.activeAgentOf : sessions.activeOf;
  const activeSession = sessionHere === undefined ? undefined : activeIn(sessionHere);
  const agentsHere = sessionHere === undefined ? [] : sessions.agentsOf(sessionHere);
  const tabsHere = sessionHere === undefined || tiled ? agentsHere : sessions.tabsOf(sessionHere);
  const sessionsShown =
    !checking &&
    (tiled ||
      (sessionHere !== undefined &&
        (copyHere === undefined ? folderHere || tabsHere.length > 0 : canStartHere)));
  const seenHere = sessionsShown && page === null ? sessionHere : undefined;
  const doneHere = tabsHere
    .filter((tab) => tab.status === "done")
    .map((tab) => `${tab.key}:${String(tab.since)}`)
    .join(" ");
  const see = sessions.see;
  useLayoutEffect(() => {
    if (seenHere !== undefined && doneHere !== "") see(seenHere);
  }, [seenHere, doneHere, see]);
  const finishedHere = tabsHere
    .filter(turnEnded)
    .map((tab) => tab.key)
    .sort()
    .join(" ");
  const listedBranches = useMemo(
    () =>
      new Map(
        [...(projects ?? []), ...cloudPlaces.copies.values()].flatMap((project) =>
          project.workspaces.map((workspace) => [
            `${project.id}/${workspace.key}`,
            workspace.branch,
          ]),
        ),
      ),
    [projects, cloudPlaces],
  );
  const listedRefs = useMemo(
    () =>
      (projects ?? [])
        .filter((project) => project.missing === null)
        .flatMap((project) =>
          project.workspaces.map((workspace) => ({
            projectId: project.id,
            workspace: workspace.key,
          })),
        ),
    [projects],
  );
  const finishedElsewhere = useMemo(() => {
    const done = new Map<string, string[]>();
    for (const tab of allSessions) {
      if (!turnEnded(tab)) continue;
      const place = `${tab.workspace.projectId}/${tab.workspace.workspace}`;
      done.set(place, [...(done.get(place) ?? []), tab.key]);
    }
    return new Map([...done].map(([place, keys]) => [place, keys.join(" ")]));
  }, [allSessions]);
  const isListed = useCallback(
    (place: string) =>
      place === workspacePlace(deckRef) ||
      listedBranches.has(place) ||
      cloudPlaces.copies.has(place.split("/")[0] ?? ""),
    [listedBranches, cloudPlaces],
  );
  useEffect(() => {
    if (projects !== undefined) forgetTrees(isListed);
  }, [projects, isListed]);
  const railPlace = hereText ?? copyHere?.id ?? null;
  const panels = useRailPanels(railPlace, isListed);
  const askPanel = panels.show;
  const showPanel = useCallback(
    (id: PanelId, ref: WorkspaceRef | null, focus = false) => {
      showRail();
      showRailTab(workspaceTab);
      if (ref !== null) askPanel({ place: workspacePlace(ref), id, focus });
    },
    [showRail, showRailTab, askPanel],
  );
  const railReads = shownHere && railOpen;
  const filesShown = railReads && panels.isOpen("files");
  const pullRequests = usePullRequests({
    listed: listedRefs,
    branches: listedBranches,
    shown: gitHere,
    detail: railReads && panels.isOpen("ready"),
    finished: finishedHere,
    finishedElsewhere,
  });
  const shownEntry = gitHere === null ? undefined : pullRequests.of(gitHere);
  const shownPullRequest = foundOf(shownEntry);
  const pullRequestFor = useCallback(
    (ref: WorkspaceRef) => foundOf(pullRequests.of(ref)),
    [pullRequests],
  );
  const merged = useMemo(() => {
    const repeated = repeatedNames(projects ?? []);
    return (projects ?? []).flatMap((project) =>
      project.missing === null
        ? project.workspaces.flatMap((workspace) =>
            workspace.key !== "main" &&
            !workspace.outside &&
            mergedOn(
              pullRequests.of({ projectId: project.id, workspace: workspace.key }),
              workspace,
            )
              ? [{ project, workspace, repo: shownProject(project, repeated) }]
              : [],
          )
        : [],
    );
  }, [projects, pullRequests]);
  const {
    diff,
    opened,
    open: openDiffTab,
    close: closeDiff,
    see: seeDiff,
  } = useOpenDiffs(gitHere, isListed);
  const frontHere = hereText !== null && front?.place === hereText ? front.tab : null;
  const diffFront = frontHere === "diff" && diff !== null;
  const diffShown = diffFront && sessionsShown && page === null && !tiled;
  const visit = useVisit(diff, diffShown);
  const visitIn = (view: ChangesShown) => (diff?.view === view ? visit : null);
  const pullRequestBase = shownPullRequest?.base ?? null;
  const branchChanges = useChanges(
    gitHere,
    "branch",
    true,
    finishedHere,
    visitIn("branch"),
    pullRequestBase,
  );
  const uncommittedRead =
    diff?.view === "uncommitted" ||
    (railReads && (filesShown || changesView === "uncommitted" || branchIsCalm(branchChanges)));
  const uncommittedChanges = useChanges(
    gitHere,
    "uncommitted",
    uncommittedRead,
    finishedHere,
    visitIn("uncommitted"),
    pullRequestBase,
  );
  const changesIn = { branch: branchChanges, uncommitted: uncommittedChanges };
  const changes = changesIn[changesView];
  const changed = hasChanges(branchChanges, uncommittedChanges);
  if (copyHere !== undefined && hereText === null && !panels.settled) panels.settle(onlyCloud);
  if (hereText !== null && !panels.settled) {
    if (roomHere) panels.settle(openByDefault(true, false));
    else if (!mainHere) panels.settle(openByDefault(false, true));
    else if (changed !== undefined) panels.settle(openByDefault(true, changed));
  }
  const changesListed = shownHere && !roomHere && changed !== false;
  const changesShown = railReads && changesListed && panels.isOpen("changes");
  const answerHere = shownEntry?.answer ?? null;
  const readyListed =
    shownHere &&
    (answerHere === null
      ? !mainHere
      : answerHere.kind !== "absent" || answerHere.reason !== "target");
  const changesCount = changeCount(changes);
  const branchList = branchChanges.list;
  const commits = branchChanges.commits?.list ?? null;
  const commitsCount = commits === null || commits.recent ? undefined : commitCount(commits);
  const header = branchChanges.header;
  const branchReason =
    branchChanges.list?.changes.kind === "unavailable"
      ? branchChanges.list.changes.reason
      : undefined;
  const commitsListed = roomHere
    ? false
    : branchList === undefined
      ? branchChanges.error !== null
      : commits === null
        ? branchReason !== "no-commits"
        : commits.entries.length > 0;
  const listedBase = header?.base;
  const knownNoBase = hereText === null ? undefined : noBase.get(hereText);
  if (hereText !== null) {
    if (
      knownNoBase === undefined &&
      railReads &&
      changesView === "branch" &&
      (branchReason === "no-base" || branchReason === "main-workspace")
    ) {
      setNoBase(new Map(noBase).set(hereText, false));
    } else if (knownNoBase !== undefined && listedBase !== undefined && listedBase !== null) {
      const next = new Map(noBase);
      next.delete(hereText);
      setNoBase(next);
    }
  }
  const listedWorkspace = useCallback(
    ({ projectId, workspace }: WorkspaceRef) =>
      (places ?? []).some(
        (project) =>
          project.id === projectId && project.workspaces.some((listed) => listed.key === workspace),
      ),
    [places],
  );
  const fileSearch = useFileSearch(changesHere, palette === "files");
  const fileTabs = useFileTabs(state, update, changesHere, listedWorkspace);
  const openFileTab = fileTabs.open;
  const activateFileTab = fileTabs.activate;
  const fileFront = frontHere === "file" && fileTabs.active !== null;
  const sessionMark = {
    place: hereText,
    active: sessionHere === undefined ? undefined : sessions.activeOf(sessionHere),
    count: sessionHere === undefined ? 0 : sessions.tabsOf(sessionHere).length,
  };
  const [seenMark, setSeenMark] = useState(sessionMark);
  const closedOne = seenMark.place === hereText && sessionMark.count < seenMark.count;
  if (
    seenMark.place !== hereText ||
    seenMark.active !== sessionMark.active ||
    seenMark.count !== sessionMark.count
  ) {
    setSeenMark(sessionMark);
    if (!closedOne) setFront(null);
  }
  const openFile = useCallback(
    (path: string) => {
      setBoardView(null);
      setPage((shown) => (creating ? shown : null));
      openFileTab(path);
      setFront(hereText === null ? null : { place: hereText, tab: "file" });
    },
    [openFileTab, hereText, creating],
  );
  const openDiff = useCallback(
    (view: ChangesShown, path: string) => {
      setBoardView(null);
      setPage((shown) => (creating ? shown : null));
      openDiffTab(view, path);
      setFront(hereText === null ? null : { place: hereText, tab: "diff" });
    },
    [openDiffTab, hereText, creating],
  );
  const showSessions = useCallback(() => {
    setFront(null);
  }, []);
  const findWorkspace = useCallback(
    (ref: WorkspaceRef) => {
      const project = projects?.find(({ id }) => id === ref.projectId);
      const workspace = project?.workspaces.find(({ key }) => key === ref.workspace);
      return project === undefined || workspace === undefined ? null : { project, workspace };
    },
    [projects],
  );
  const notesFolder = useCallback(
    (ref: WorkspaceRef) => {
      const found = findWorkspace(ref);
      if (found === null) return null;
      const folder = found.workspace.folder === "" ? found.project.folder : found.workspace.folder;
      return { folder, branch: found.workspace.branch };
    },
    [findWorkspace],
  );
  const notesLabel = useCallback(
    (ref: WorkspaceRef) => {
      const found = findWorkspace(ref);
      return found === null ? null : workspaceLabel(found.project, found.workspace);
    },
    [findWorkspace],
  );
  const paneNotes = usePaneNotes({
    notes: reviewNotes,
    here: changesHere,
    sessions,
    lists: { branch: branchChanges.list, uncommitted: uncommittedChanges.list },
    front: diffShown,
    folderOf: notesFolder,
    labelOf: notesLabel,
    onShow: (tab) => {
      if (changesHere === null || workspacePlace(tab.workspace) !== workspacePlace(changesHere)) {
        select(tab.workspace);
      }
      sessions.activate(tab.key);
    },
    onOpen: openDiff,
    notify,
  });
  const viewsHere = hereText === null ? undefined : openViews.get(hereText);
  const openHere = (viewsHere?.keys ?? []).flatMap((key) =>
    tabViews.filter((view) => view.key === key),
  );
  const activeView = openHere.find((view) => view.key === viewsHere?.active) ?? openHere.at(-1);
  const viewFront = frontHere === "view" ? activeView : undefined;
  const openView = useCallback(
    (key: string) => {
      if (hereText === null) return;
      setBoardView(null);
      setPage((shown) => (creating ? shown : null));
      setOpenViews((current) => {
        const keys = current.get(hereText)?.keys ?? [];
        return new Map(current).set(hereText, {
          keys: keys.includes(key) ? keys : [...keys, key],
          active: key,
        });
      });
      setFront({ place: hereText, tab: "view" });
    },
    [hereText, creating],
  );
  const closeView = useCallback(
    (key: string) => {
      if (hereText === null) return;
      setOpenViews((current) => {
        const shown = current.get(hereText);
        if (shown === undefined) return current;
        const keys = shown.keys.filter((each) => each !== key);
        const next = new Map(current);
        if (keys.length === 0) next.delete(hereText);
        else
          next.set(hereText, {
            keys,
            active: shown.active === key ? (keys.at(-1) ?? "") : shown.active,
          });
        return next;
      });
      if (activeView?.key === key && frontHere === "view") setFront(null);
    },
    [hereText, activeView, frontHere],
  );
  const review = useReview({
    diff,
    files: diff === null ? [] : filesOf(changesIn[diff.view].list),
    visit,
    answeredVisit: diff === null ? null : changesIn[diff.view].answeredVisit,
    front: diffShown,
    opened,
    onSee: seeDiff,
    onOpen: openDiff,
  });
  const mainIsBase = mainHere && branchChanges.error === null && branchReason === "main-workspace";
  const barView: ChangesShown = mainIsBase ? "uncommitted" : "branch";
  const barChanges = changesIn[barView];
  const barReads = !mainIsBase || uncommittedRead;
  const barTotals = barReads && barChanges.error === null ? changeTotals(barChanges.list) : null;
  const barLines = barTotals !== null && barTotals.added + barTotals.removed > 0 ? barTotals : null;
  const barPlace = changesHere === null ? null : changesPlace(changesHere, barView);
  const barFiles = barPlace !== null && barChanges.fresh ? filesOf(barChanges.list) : null;
  const unopenedFiles =
    barPlace === null || barFiles === null
      ? null
      : barFiles.filter((file) =>
          isUnopened(
            opened,
            barPlace,
            file,
            review.seenInFront && diff?.view === barView && diff.path === file.path,
          ),
        );
  const toReview = unopenedFiles?.find(({ stamped }) => stamped);
  const listHere = branchChanges.fresh ? branchChanges.list : undefined;
  const branchHere = selectedWorkspace?.branch ?? null;
  const sameBranch = listHere === undefined || listHere.branch === branchHere;
  const step =
    changesHere === null || selectedWorkspace === undefined
      ? null
      : nextStep({
          ...pullRequestFacts(shownEntry, branchHere),
          agreed: sameBranch,
          sessions: agentsHere,
          nestedAlone:
            holderHere !== undefined && agentsHere.every(({ status }) => status === "stopped"),
          archivable: archivableWorkspace !== undefined,
          holds:
            selectedProject?.workspaces.some(({ inside }) => inside === selectedWorkspace.key) ===
            true,
          unopened: unopenedFiles === null ? null : toReview !== undefined,
          undrawn:
            barPlace === null ||
            barFiles?.some((file) => isUnopened(opened, barPlace, file, false)) === true,
          whole: listHere !== undefined && isWhole(listHere),
          settledHead: listHere?.settledHead ?? null,
        });
  const layoutShown =
    diffShown && !diffNarrow && review.shown !== null && sideOnly(review.shown.letter) === null;
  const centreFiles: CentreFiles = {
    paths: fileTabs.paths,
    active: fileTabs.active,
    front: fileFront,
    onActivate: (index) => {
      activateFileTab(index);
      setFront(hereText === null ? null : { place: hereText, tab: "file" });
    },
    onClose: fileTabs.close,
    diff:
      diff === null
        ? null
        : {
            path: diff.path,
            front: diffFront,
            onActivate: () => {
              setFront(hereText === null ? null : { place: hereText, tab: "diff" });
            },
            onClose: closeDiff,
          },
    views: {
      open: openHere,
      offered: viewsOpenable ? tabViews : [],
      front: viewFront?.key ?? null,
      onOpen: openView,
      onActivate: (key) => {
        if (hereText === null) return;
        setOpenViews((current) => {
          const shown = current.get(hereText);
          return shown === undefined
            ? current
            : new Map(current).set(hereText, { ...shown, active: key });
        });
        setFront({ place: hereText, tab: "view" });
      },
      onClose: closeView,
    },
  };
  const openedByName = useRef<string | null>(null);
  const openFound = useCallback(
    (path: string) => {
      openedByName.current = path;
      openFile(path);
    },
    [openFile],
  );
  useEffect(() => {
    if (fileShown === null) return;
    if (openedByName.current !== fileShown.path) return;
    openedByName.current = null;
    let frame = 0;
    let tries = 60;
    const focusOpened = () => {
      const viewer = document.querySelector<HTMLElement>("[data-testid='file-pane'] textarea");
      if (viewer !== null) {
        viewer.focus();
        return;
      }
      tries -= 1;
      if (fileShown.kind === "text" && tries > 0) {
        frame = requestAnimationFrame(focusOpened);
        return;
      }
      document
        .querySelector<HTMLElement>("[data-testid^='file-tab-'][aria-selected='true']")
        ?.focus();
    };
    frame = requestAnimationFrame(focusOpened);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [fileShown]);
  const shownPullRequestUrl = shownPullRequest?.url ?? null;
  const activeAt = tabsHere.findIndex((tab) => tab.key === activeSession);
  const neighbour = (step: number) =>
    tabsHere.length < 2 ? undefined : tabsHere.at((activeAt + step) % tabsHere.length)?.key;
  const nextSession = neighbour(1);
  const previousSession = neighbour(-1);
  const [sessionMoved, setSessionMoved] = useState({ text: "", count: 0 });
  const moveTab = sessions.move;
  const moveSession = useCallback(
    (key: string, before: string | null) => {
      const moved = allSessions.find((tab) => tab.key === key);
      if (moved === undefined) return;
      const rest = allSessions.filter(
        (tab) => tab !== moved && sameRef(tab.workspace, moved.workspace),
      );
      const at = before === null ? rest.length : rest.findIndex((tab) => tab.key === before);
      if (at === -1) return;
      moveTab(key, before);
      setSessionMoved(({ count }) => ({
        text: `${visibleText(moved.name)} moved, ${String(at + 1)} of ${String(rest.length + 1)}`,
        count: count + 1,
      }));
    },
    [allSessions, moveTab],
  );
  const leftSession = activeAt > 0 ? tabsHere[activeAt - 1]?.key : undefined;
  const canMoveRight = activeAt !== -1 && activeAt < tabsHere.length - 1;
  const pastRightSession = canMoveRight ? (tabsHere[activeAt + 2]?.key ?? null) : undefined;
  const settingsShown = page?.kind === "settings";
  const modal =
    archiving !== null ||
    archivingMerged !== null ||
    removing !== null ||
    closing.question !== null ||
    asking !== null ||
    pasting !== null ||
    askedAct !== null ||
    creating;
  const liveTerminals = liveIn(
    allSessions.filter((tab) => !cloudPlaces.copies.has(tab.workspace.projectId)),
  );
  const liveInCopy = liveIn(
    allSessions.filter((tab) => changesHere !== null && tab.workspace.projectId === copyHere?.id),
  );
  const finishedTabs = allSessions
    .filter(turnEnded)
    .map((tab) => tab.key)
    .sort()
    .join(" ");
  const localProcesses = useProcesses({
    ...{ copy: null, live: liveTerminals },
    ...{ finished: finishedTabs, notify },
  });
  const copyProcesses = useProcesses({
    ...{ copy: copyHere?.id ?? null, live: liveInCopy },
    ...{ finished: finishedTabs, notify },
  });
  const processes = copyHere === undefined ? localProcesses : copyProcesses;
  useEffect(() => {
    if (finishedTabs !== "") refresh();
  }, [finishedTabs, refresh]);
  const refreshProcesses = processes.refresh;
  const processesHere = changesHere === null ? [] : processes.rowsOf(changesHere);
  const stopProblem = changesHere === null ? null : processes.stopProblemOf(changesHere);
  const moreProcesses = changesHere === null ? 0 : processes.moreOf(changesHere);
  const runningListed = processesHere.length > 0 || stopProblem !== null;
  const runningShown = railReads && runningListed && panels.isOpen("running");
  useEffect(() => {
    if (runningShown) refreshProcesses();
  }, [runningShown, refreshProcesses]);
  const processesFor = useCallback(
    (ref: WorkspaceRef) => localProcesses.rowsOf(ref).length,
    [localProcesses],
  );
  const hasSession = useCallback(
    (ref: WorkspaceRef) =>
      openAgents.some(
        (tab) =>
          tab.workspace.projectId === ref.projectId && tab.workspace.workspace === ref.workspace,
      ),
    [openAgents],
  );

  const askRemove = useCallback(
    (project: ProjectView) => {
      const parent = shownParent(project, repeatedNames(projects ?? []));
      setRemoving({
        projectId: project.id,
        name: parent === undefined ? project.name : `${project.name} in ${parent}`,
        worktrees: project.worktrees,
        ...runningHere(project, allSessions, (ref) => localProcesses.rowsOf(ref).length),
      });
    },
    [projects, allSessions, localProcesses],
  );
  const removeFromWindow = useCallback(
    (project: ProjectView) => {
      if (creating) return;
      if (pageRepo?.id !== project.id) closePage();
      askRemove(project);
    },
    [creating, pageRepo, closePage, askRemove],
  );
  const openAbout = useCallback(
    (project: ProjectView) => {
      if (creating) return;
      setPage(
        alone.has(project.id)
          ? { kind: "copy-settings", copyId: project.id }
          : { kind: "repo", projectId: project.id },
      );
    },
    [creating, alone],
  );
  const askArchive = useCallback((project: ProjectView, workspace: WorkspaceView) => {
    setArchiving({ project, workspace });
  }, []);
  const sessionName = useCallback(
    (terminalId: string) => allSessions.find((tab) => tab.terminalId === terminalId)?.name,
    [allSessions],
  );
  const askProcessPort = useCallback((url: string) => {
    setAsking({ address: url, description: portLinkSentence });
  }, []);
  const allReasons = useMemo(
    () => inboxReasons(openAgents, pullRequests.needing),
    [openAgents, pullRequests.needing],
  );
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const inPlaces = useCallback(
    ({ projectId, workspace }: WorkspaceRef) =>
      (places ?? []).some(
        (project) =>
          project.id === projectId && project.workspaces.some((listed) => listed.key === workspace),
      ),
    [places],
  );
  const inbox = useMemo(
    () =>
      inboxRows(
        allReasons.filter((reason) => !dismissed.has(dismissKey(reason))),
        inPlaces,
      ),
    [allReasons, dismissed, inPlaces],
  );
  const unopened = useMemo(
    () => doneTargets(sessions.listed, inPlaces),
    [sessions.listed, inPlaces],
  );
  const [onScreenTabs, setOnScreenTabs] = useState("");
  const [cardSlot, setCardSlot] = useState<CardSlot | null>(null);
  const waitingReasons = useMemo(() => inbox.flatMap((row) => row.reasons), [inbox]);
  const waitingTabs = useMemo(
    () => new Set(allReasons.flatMap((reason) => (reason.kind === "session" ? [reason.tab] : []))),
    [allReasons],
  );
  const paneShown = sessionsShown && (page === null || settingsShown);
  const turn = useMemo(
    () =>
      state.answerCards
        ? cardTurn(
            waitingReasons,
            new Set(paneShown ? onScreenTabs.split(" ").filter((key) => key !== "") : []),
          )
        : undefined,
    [state.answerCards, waitingReasons, paneShown, onScreenTabs],
  );
  const dismiss = useCallback(
    (reasons: readonly InboxReason[]) => {
      const live = new Set(allReasons.map(dismissKey));
      setDismissed(
        (current) =>
          new Set([...[...current].filter((key) => live.has(key)), ...reasons.map(dismissKey)]),
      );
      for (const reason of reasons) {
        void invoke(
          "inbox.dismiss",
          reason.kind === "session"
            ? { session: reason.terminalId }
            : { pullRequest: reason.workspace },
        );
      }
    },
    [allReasons],
  );
  const needing = useMemo(
    () => inbox.map(({ workspace }) => `${workspace.projectId}/${workspace.workspace}`).join("\n"),
    [inbox],
  );
  const seenNeeding = useRef(new Set(needing.split("\n")));
  useEffect(() => {
    const now = needing.split("\n");
    if (settingsShown && now.some((place) => place !== "" && !seenNeeding.current.has(place)))
      notify(needsYouBehind, "info");
    seenNeeding.current = new Set(now);
  }, [needing, settingsShown, notify]);
  const [wentToDone, setWentToDone] = useState<string | null>(null);
  const selectedPlace = selection === null ? null : workspacePlace(selection);
  const [placeBefore, setPlaceBefore] = useState(selectedPlace);
  if (placeBefore !== selectedPlace) {
    setPlaceBefore(selectedPlace);
    if (wentToDone !== selectedPlace) setWentToDone(null);
  }
  const nextNeed = nextInboxTarget(
    inbox,
    unopened,
    selection,
    selectedPlace !== null && selectedPlace === wentToDone,
  );
  const pixelFor = useCallback(
    (projectId: string, workspace: WorkspaceKey) =>
      pullRequests.needing.some(
        (need) => need.workspace.projectId === projectId && need.workspace.workspace === workspace,
      )
        ? "needs-you"
        : sessions.pixelFor(projectId, workspace),
    [pullRequests, sessions],
  );
  const nested = useMemo(
    () =>
      workspaceGroups(selectedProject?.workspaces ?? []).find(
        ({ workspace }) => workspace.key === hereKey,
      )?.nested ?? [],
    [selectedProject, hereKey],
  );
  const nestedNeeding =
    hereId === undefined
      ? 0
      : nested.filter(({ key }) => pixelFor(hereId, key) === "needs-you").length;
  const switcher = useMemo<SwitcherItem[]>(() => {
    const listed = [...(projects ?? []), ...[...alone.values()].map(cloudPlace)];
    const repeated = repeatedNames(listed);
    return listed
      .filter((project) => project.missing === null)
      .flatMap((project) =>
        project.workspaces.map((workspace) => ({
          ref: { projectId: project.id, workspace: workspace.key },
          label:
            workspace.branch === null && alone.has(project.id)
              ? "Cloud"
              : workspaceLabel(project, workspace),
          testKey: workspace.name ?? "main",
          project: project.name,
          parent: shownParent(project, repeated),
          pixel: pixelFor(project.id, workspace.key),
        })),
      );
  }, [pixelFor, projects, alone]);
  const agents = useMemo(
    () => agentList(sessions.listed, places ?? [], pullRequestFor, pullRequests.needing),
    [sessions.listed, places, pullRequestFor, pullRequests.needing],
  );
  const openAgent = useCallback(
    (agent: AgentItem) => {
      if (boardShown) bring(agent.tab, focusedKey);
      if (tiles.some((tile) => sameRef(agent.ref, tile.ref))) choose(agent.ref);
      else select(agent.ref);
      activateSession(agent.tab);
      focusSession(agent.terminalId);
    },
    [tiles, choose, select, activateSession, boardShown, bring, focusedKey],
  );
  const openFromInbox = useCallback(
    (target: InboxTarget) => {
      if (modal) return;
      setPalette(null);
      if (tiles.some((tile) => sameRef(target.workspace, tile.ref))) choose(target.workspace);
      else select(target.workspace);
      if (target.kind === "pull-request") {
        const onBoard = (tile: RepoTile) => placed?.includes(tile.tab.key) === true;
        const here = tiles.filter((tile) => sameRef(target.workspace, tile.ref));
        const shown =
          here.find((tile) => tile.tab.key === sessions.activeAgentOf(tile.ref)) ?? here[0];
        const placedHere = here.find(onBoard);
        if (boardShown && shown !== undefined && !onBoard(shown)) {
          if (placedHere === undefined) bring(shown.tab.key, focusedKey);
          activateSession((placedHere ?? shown).tab.key);
        }
        showPanel("ready", target.workspace);
        return;
      }
      if (boardShown) bring(target.tab, focusedKey);
      activateSession(target.tab);
      focusSession(target.terminalId);
    },
    [
      modal,
      tiles,
      choose,
      select,
      activateSession,
      showPanel,
      boardShown,
      bring,
      focusedKey,
      placed,
      sessions,
    ],
  );
  const fromNotice = useRef({ inbox, openFromInbox });
  useEffect(() => {
    fromNotice.current = { inbox, openFromInbox };
  }, [inbox, openFromInbox]);
  useEffect(
    () =>
      subscribe("notices.open", ({ workspace }) => {
        const { inbox: rows, openFromInbox: openRow } = fromNotice.current;
        const target = noticeTarget(rows, workspace);
        if (target !== undefined) openRow(target);
      }),
    [],
  );
  const newWorkspace = useCallback(
    (projectId: string) => {
      if (creating) return;
      setPalette(null);
      setPage({ kind: "new-workspace", projectId });
    },
    [creating],
  );
  const created = (
    project: ProjectView,
    workspace: WorkspaceView,
    agent: AgentKey,
    request: string | undefined,
  ) => {
    const ref = { projectId: project.id, workspace: workspace.key };
    upsertWorkspace(project.id, workspace);
    select(ref);
    if (!openSession(ref, agent, false, request)) notify(tabLimitSentence, "error");
    else if (workspace.name !== null)
      notify(`${workspace.name} is ready in ${project.name}.`, "info");
  };
  const agentUsed = useCallback(
    (agent: AgentKey) => {
      update((current) => (current.agent === agent ? current : { ...current, agent }), true);
    },
    [update],
  );
  const closeArchive = useCallback(() => {
    setArchiving(null);
  }, []);
  const focusIfLost = useCallback((first?: string) => {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active !== null && active !== document.body && active.isConnected) return;
      firstVisible([
        ...(first === undefined ? [] : [first]),
        "[data-testid='start-page'] button",
        "[aria-label='Sidebar'] nav [draggable] button",
        "[aria-label='Sidebar'] button[aria-label='Add a project']",
        "[data-testid='sidebar-show']",
      ])?.focus();
    });
  }, []);
  const settingsOf = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    settingsOf.current = openPage?.kind === "repo" ? openPage.projectId : undefined;
  }, [openPage]);
  useEffect(() => {
    if (landed > 0) focusIfLost();
  }, [landed, focusIfLost]);
  useEffect(() => {
    if (!boardShown) return;
    return () => {
      focusIfLost("[data-testid='terminal'] textarea");
    };
  }, [boardShown, focusIfLost]);
  const removeProject = useCallback(
    async (projectId: string, name: string, worktrees: string | undefined) => {
      const before = state.selected;
      const forgot = await remove(projectId);
      if (forgot === undefined) return;
      forgetProject(projectId);
      reviewNotes.forget((place) => place.startsWith(`${projectId}/`));
      forgetDraft(projectId);
      if (filterNow.current.includes(projectId)) {
        changeFilter((current) => current.filter((id) => id !== projectId));
      }
      setPage((shown) => (shown?.kind === "repo" && shown.projectId === projectId ? null : shown));
      const shown = settingsOf.current === projectId;
      update(
        (current) => ({
          ...current,
          pinned: current.pinned.filter((id) => id !== projectId),
          selected:
            (shown && current.selected === before) || current.selected?.projectId === projectId
              ? null
              : current.selected,
        }),
        true,
      );
      setLanded((count) => count + 1);
      refresh();
      notify(forgotSentence(name, forgot, worktrees), "notice");
    },
    [state.selected, remove, forgetProject, reviewNotes, changeFilter, update, refresh, notify],
  );
  const closeRemoving = useCallback(() => {
    setRemoving(null);
  }, []);
  const leaveArchived = (projectId: string, key: string) => {
    dropWorkspace(projectId, key);
    forgetWorkspace({ projectId, workspace: key });
    reviewNotes.forget((place) => place === workspacePlace({ projectId, workspace: key }));
    update(
      (current) =>
        current.selected?.projectId === projectId && current.selected.workspace === key
          ? { ...current, selected: { projectId, workspace: "main" } }
          : current,
      true,
    );
  };
  const archived = (leftover: string | null) => {
    if (archiving === null) return;
    const { key, name, branch } = archiving.workspace;
    leaveArchived(archiving.project.id, key);
    notify(archivedSentence(String(name), branch, leftover), leftover === null ? "info" : "error");
    setArchiving(null);
    focusIfLost();
  };
  const closeArchiveMerged = useCallback(() => {
    setArchivingMerged(null);
  }, []);
  const archivedMerged = (archived: readonly ArchivedWorkspace[], failed: number) => {
    if (archived.length > 0) {
      const lost = failed > 0 || archived.some(({ leftover }) => leftover !== null);
      notify(archivedMergedSentence(archived, failed), lost ? "error" : "info");
    }
    if (failed > 0) return;
    setArchivingMerged(null);
    focusIfLost();
  };
  const railViewShown =
    railOpen && hereText !== null && copyHere === undefined ? railView : undefined;
  const shownViews = [
    ...(viewFront !== undefined && sessionsShown && page === null ? [viewFront.key] : []),
    ...(railViewShown === undefined ? [] : [railViewShown.key]),
  ].join("\n");
  useWatchedViews(
    [
      ...(viewFront !== undefined && sessionsShown && page === null && !tiled ? [viewFront] : []),
      ...(railViewShown === undefined ? [] : [railViewShown]),
    ].map((view) => view.extensionId),
    viewContext,
  );
  const viewCommands = useMemo(
    (): Command[] => [
      ...railViews.map((view): Command => ({
        id: `extension.show-${view.testKey}`,
        title: `Show ${visibleText(view.title)}`,
        available: !nothingOpen && copyHere === undefined && !checking,
        run: () => {
          setPalette(null);
          showRail();
          showRailTab(view.key);
        },
      })),
      ...tabViews.map((view): Command => ({
        id: `extension.open-${view.testKey}`,
        title: `Open ${visibleText(view.title)}`,
        available: viewsOpenable,
        run: () => {
          setPalette(null);
          openView(view.key);
        },
      })),
      {
        id: "extension.reload",
        title: "Reload this view",
        available: shownViews !== "",
        run: () => {
          for (const key of shownViews.split("\n")) reloadView(key);
        },
      },
    ],
    [
      railViews,
      tabViews,
      nothingOpen,
      copyHere,
      checking,
      viewsOpenable,
      shownViews,
      showRail,
      showRailTab,
      openView,
      reloadView,
    ],
  );
  const registry = useMemo(() => {
    const theme = (choice: ThemeChoice) => () => {
      update((current) => ({ ...current, theme: choice }), true);
    };
    const newSession = (agent: AgentKey) => () => {
      if (sessionHere === undefined) return;
      if (openSession(sessionHere, agent, false)) setPalette(null);
      else notify(tabLimitSentence, "error");
    };
    const notifications = (on: boolean) => () => {
      update((current) => ({ ...current, notifications: on }), true);
      notify(on ? notificationsOn : notificationsOff, "info");
    };
    const answerCards = (on: boolean) => () => {
      update((current) => ({ ...current, answerCards: on }), true);
      notify(on ? answerCardsOn : answerCardsOff, "info");
    };
    return createCommandRegistry(
      guarded(
        [
          {
            id: "palette.commands",
            title: "Open the command menu",
            shortcut: { key: "k" },
            available: true,
            run: () => {
              setPalette((open) => (open === "commands" ? null : "commands"));
            },
          },
          {
            id: "project.add",
            title: "Add a project",
            shortcut: { key: "o" },
            available: true,
            run: async () => {
              dismissToast();
              showSidebar();
              open(await add());
            },
          },
          {
            id: "project.about",
            title: "Project settings",
            available: aboutRepo !== undefined,
            run: () => {
              if (aboutRepo !== undefined) openAbout(aboutRepo);
            },
          },
          {
            id: "project.remove",
            title: "Remove this project",
            available: aboutRepo !== undefined,
            run: () => {
              if (aboutRepo !== undefined) removeFromWindow(aboutRepo);
            },
          },
          {
            id: "project.pin",
            title: aboutPinned ? "Unpin this project" : "Pin this project",
            available: aboutRepo !== undefined,
            run: () => {
              if (aboutRepo !== undefined) pin(aboutRepo.id, !aboutPinned);
            },
          },
          {
            id: "project.up",
            title: "Move this project up",
            available: above !== undefined,
            run: () => {
              if (removable !== undefined && above !== undefined) {
                moveProject(removable.id, above, isPinned);
              }
            },
          },
          {
            id: "project.down",
            title: "Move this project down",
            available: twoBelow !== undefined,
            run: () => {
              if (removable !== undefined && twoBelow !== undefined) {
                moveProject(removable.id, twoBelow, isPinned);
              }
            },
          },
          {
            id: "deck.show",
            title: "Go to the Deck",
            shortcut: { key: "0" },
            available: true,
            run: showDeck,
          },
          {
            id: "workspace.new",
            title: "New workspace",
            shortcut: { key: "n" },
            available: newWorkspaceIn !== undefined,
            run: () => {
              if (newWorkspaceIn !== undefined) newWorkspace(newWorkspaceIn);
            },
          },
          {
            id: "workspace.archive",
            title: "Archive this workspace",
            available: archivable !== undefined,
            run: () => {
              if (archivable === undefined || archivableWorkspace === undefined) return;
              setArchiving({ project: archivable, workspace: archivableWorkspace });
            },
          },
          {
            id: "workspace.archive-merged",
            title: "Archive merged workspaces",
            available: merged.length > 0,
            run: () => {
              setArchivingMerged(merged);
            },
          },
          {
            id: "session.new",
            title: `New ${agentHere.name} session`,
            shortcut: { key: "t" },
            available: sessionHere !== undefined && canStartHere,
            run: newSession(agentHere.agent),
          },
          ...choicesHere.map(({ agent, name }) => ({
            id: `agent.${agent}` as const,
            title: `Start ${name}`,
            available: sessionHere !== undefined && canStartHere,
            run: newSession(agent),
          })),
          {
            id: "terminal.open",
            title: "Open the terminal",
            available: sessionHere !== undefined && canStartHere,
            run: () => {
              if (sessionHere === undefined) return;
              if (!openTerminal(sessionHere)) {
                notify(tabLimitSentence, "error");
                return;
              }
              flushSync(() => {
                setPalette(null);
                setFront(null);
                select(sessionHere);
              });
              focusColumn(
                "column-centre",
                '[data-testid="restart-terminal"], [data-testid="terminal"]:not(:has([data-testid="restart-terminal"])) textarea',
              );
            },
          },
          ...viewCommands,
          {
            id: "session.close",
            title: "Close this session",
            available: activeSession !== undefined,
            run: () => {
              if (activeSession !== undefined) askToCloseSession(activeSession);
            },
          },
          {
            id: "session.next",
            title: "Go to the next session",
            available: nextSession !== undefined,
            run: () => {
              if (nextSession === undefined) return;
              if (boardShown) bring(nextSession, focusedKey);
              activateSession(nextSession);
            },
          },
          {
            id: "session.previous",
            title: "Go to the previous session",
            available: previousSession !== undefined,
            run: () => {
              if (previousSession === undefined) return;
              if (boardShown) bring(previousSession, focusedKey);
              activateSession(previousSession);
            },
          },
          {
            id: "session.left",
            title: "Move this session left",
            available: leftSession !== undefined,
            run: () => {
              if (activeSession !== undefined && leftSession !== undefined) {
                moveSession(activeSession, leftSession);
              }
            },
          },
          {
            id: "session.right",
            title: "Move this session right",
            available: pastRightSession !== undefined,
            run: () => {
              if (activeSession !== undefined && pastRightSession !== undefined) {
                moveSession(activeSession, pastRightSession);
              }
            },
          },
          {
            id: "inbox.next",
            title: "Go to what needs you",
            shortcut: { key: "j" },
            available: nextNeed !== undefined,
            run: () => {
              if (nextNeed === undefined) return;
              setWentToDone(
                unopened.includes(nextNeed) ? workspacePlace(nextNeed.workspace) : null,
              );
              openFromInbox(nextNeed);
            },
          },
          {
            id: "agents.show",
            title: "Show every agent",
            shortcut: { key: "g" },
            available: true,
            run: () => {
              setPalette(null);
              if (page?.kind === "agents" || boardShown) {
                closeAgents();
                return;
              }
              showAgents(agentsView);
            },
          },
          {
            id: "inbox.show",
            title: "Show Inbox",
            available: true,
            run: () => {
              setPalette(null);
              setChecking(false);
              setBoardView(null);
              setPage((shown) => (shown?.kind === "inbox" ? null : { kind: "inbox" }));
            },
          },
          {
            id: "project.agents",
            title: "Show its agents",
            available: selectedProject !== undefined && !deckHere,
            run: () => {
              if (selectedProject !== undefined) showProjectAgents(selectedProject.id);
            },
          },
          {
            id: "board.even-out",
            title: "Even out the board",
            available: boardShown && board.layout.length > 0 && !boardView.filled,
            run: board.evenOut,
          },
          {
            id: "palette.switcher",
            title: "Go to a workspace",
            shortcut: { key: "p" },
            available: true,
            run: () => {
              setPalette((open) => (open === "switcher" ? null : "switcher"));
            },
          },
          {
            id: "sidebar.toggle",
            title: sidebarShown ? "Hide the sidebar" : "Show the sidebar",
            shortcut: { key: "b" },
            available: true,
            run: () => {
              const inside = document.activeElement?.closest(`#${sidebarId}`) != null;
              const showing =
                document.activeElement?.closest("[data-testid='sidebar-show']") != null;
              update(
                (current) => ({
                  ...current,
                  sidebar: current.sidebar === "shown" ? "hidden" : "shown",
                }),
                true,
              );
              if (inside || showing)
                focusAfterToggle({ target: inside ? "sidebar-show" : "sidebar-toggle" });
            },
          },
          {
            id: "rail.toggle",
            title: railOpen ? "Hide the rail" : "Show the rail",
            shortcut: { key: "e" },
            available: !nothingOpen,
            run: () => {
              if (!railOpen) {
                const opener = "[data-testid='rail-open'], [data-testid='rail-show']";
                const showing = document.activeElement?.closest(opener) != null;
                showRail();
                if (showing) focusAfterToggle({ target: "rail-hide" });
              } else {
                const inside =
                  document.activeElement?.closest("[data-testid='column-rail']") != null;
                update((current) => ({ ...current, rail: "hidden" }), true);
                if (inside) {
                  requestAnimationFrame(() => {
                    document.querySelector<HTMLElement>("[data-testid='rail-show']")?.focus();
                  });
                }
              }
            },
          },
          {
            id: "focus.sidebar",
            title: "Focus the sidebar",
            available: true,
            run: () => {
              if (!sidebarShown) {
                flushSync(() => {
                  update((current) => ({ ...current, sidebar: "shown" }), true);
                });
              }
              focusColumn("column-sidebar", '[aria-current="true"]');
            },
          },
          {
            id: "focus.repository",
            title: "Focus the repository",
            available: !nothingOpen,
            run: () => {
              if (!railOpen)
                flushSync(() => {
                  showRail();
                });
              focusColumn("column-rail", '[data-panel] h2 > [aria-expanded="true"]');
            },
          },
          {
            id: "focus.terminal",
            title: "Focus the terminal",
            available: true,
            run: () => {
              flushSync(() => {
                setFront(null);
              });
              focusColumn("column-centre", '[data-testid="terminal"] textarea');
            },
          },
          {
            id: "settings.show",
            title: "Open settings",
            shortcut: { key: ",", ctrlAlone: true },
            available: true,
            run: () => {
              setPalette(null);
              setPage((shown) => (shown?.kind === "settings" ? null : { kind: "settings" }));
            },
          },
          {
            id: "profiles.new",
            title: "New profile",
            available: profileList.loaded && profileList.profiles.length < profileLimits.profiles,
            run: () => {
              setPalette(null);
              openProfile(null);
            },
          },
          {
            id: "tools.check",
            title: "Check git, gh and Claude Code",
            available: true,
            run: () => {
              setChecking(true);
            },
          },
          {
            id: "updates.restart",
            title: "Restart to update",
            available: updateReady !== null,
            run: async () => {
              const answer = await invoke("updates.restart", {});
              if (!answer.ok) notify(answer.error.message, "error");
            },
          },
          {
            id: "updates.changes",
            title: `See what changed in Satellite ${satelliteVersion}`,
            available: release !== null,
            run: () => {
              setPalette(null);
              if (release !== null) askAboutLink(release.address, release.description);
            },
          },
          {
            id: "guide.show",
            title: "Show the guide",
            available: guideListed,
            run: () => {
              showSidebar();
              showGuide();
            },
          },
          {
            id: "theme.system",
            title: "Follow the system theme",
            available: true,
            run: theme("system"),
          },
          { id: "theme.light", title: "Use the light theme", available: true, run: theme("light") },
          { id: "theme.dark", title: "Use the dark theme", available: true, run: theme("dark") },
          ...curatedThemes.map(({ id, name }) => ({
            id: `theme.${id}` as const,
            title: `Use the ${name} theme`,
            available: true,
            run: theme(id),
          })),
          {
            id: "notifications.off",
            title: "Turn notifications off",
            available: state.notifications,
            run: notifications(false),
          },
          {
            id: "notifications.on",
            title: "Turn notifications on",
            available: !state.notifications,
            run: notifications(true),
          },
          {
            id: "answer-cards.off",
            title: "Turn answer cards off",
            available: state.answerCards,
            run: answerCards(false),
          },
          {
            id: "answer-cards.on",
            title: "Turn answer cards on",
            available: !state.answerCards,
            run: answerCards(true),
          },
          {
            id: "files.show",
            title: "Show the files",
            available: shownHere,
            run: () => {
              showPanel("files", changesHere, true);
            },
          },
          {
            id: "changes.show",
            title: "Show the changes",
            available: changesListed,
            run: () => {
              showPanel("changes", changesHere, true);
            },
          },
          {
            id: "pull-request.show",
            title: "Show what blocks the merge",
            available: readyListed,
            run: () => {
              showPanel("ready", changesHere, true);
            },
          },
          {
            id: "processes.show",
            title: "Show running processes",
            available: runningListed,
            run: () => {
              showPanel("running", changesHere, true);
            },
          },
          {
            id: "pull-request.open",
            title: "Open the pull request on GitHub",
            available: shownHere && shownPullRequestUrl !== null,
            run: () => {
              if (shownPullRequestUrl !== null) askPullRequestLink(shownPullRequestUrl);
            },
          },
          {
            id: "files.open",
            title: "Open a file by name",
            shortcut: { key: "f" },
            available: shownHere,
            run: () => {
              setPalette((open) => (open === "files" ? null : "files"));
            },
          },
          {
            id: "changes.branch",
            title: "Show the branch's changes",
            available: changesShown && changesView === "uncommitted",
            run: () => {
              setChangesView("branch");
            },
          },
          {
            id: "changes.uncommitted",
            title: "Show uncommitted changes",
            available: changesShown && changesView === "branch",
            run: () => {
              setChangesView("uncommitted");
            },
          },
          {
            id: "changes.inline",
            title: "Show the diff inline",
            available: layoutShown && !diffInline,
            run: () => {
              setDiffInline(true);
            },
          },
          ...tiles.slice(0, 9).flatMap((tile, index) => {
            const id = tileCommand(index);
            return id === undefined
              ? []
              : [
                  {
                    id,
                    title: `Focus ${tileName(tile, boardShown)}`,
                    shortcut: { key: String(index + 1) },
                    available: true,
                    run: () => {
                      focusTile(tile);
                    },
                  },
                ];
          }),
          {
            id: "tile.fill",
            title:
              boardView?.filled === true ? "Show every tile" : "Fill the centre with this tile",
            shortcut: { key: "Enter" },
            available: tileHere !== undefined && tiles.length > 1,
            run: () => {
              setBoardView((current) =>
                current === null ? null : { ...current, filled: !current.filled },
              );
            },
          },
          {
            id: "changes.side-by-side",
            title: "Show the diff side by side",
            available: layoutShown && diffInline,
            run: () => {
              setDiffInline(false);
            },
          },
        ],
        notify,
        modal,
        closePage,
      ).concat(zoomCommands),
    );
  }, [
    unopened,
    viewCommands,
    showDeck,
    deckHere,
    closePage,
    modal,
    bring,
    updateReady,
    askAboutLink,
    focusedKey,
    state.notifications,
    state.answerCards,
    agentHere,
    choicesHere,
    newWorkspaceIn,
    archivable,
    archivableWorkspace,
    merged,
    update,
    add,
    open,
    aboutRepo,
    openAbout,
    removeFromWindow,
    removable,
    above,
    twoBelow,
    moveProject,
    pin,
    isPinned,
    aboutPinned,
    notify,
    dismissToast,
    sessionHere,
    canStartHere,
    activeSession,
    nextSession,
    previousSession,
    leftSession,
    pastRightSession,
    moveSession,
    openSession,
    openTerminal,
    select,
    askToCloseSession,
    activateSession,
    nextNeed,
    openFromInbox,
    changesShown,
    shownHere,
    changesHere,
    changesListed,
    readyListed,
    runningListed,
    railOpen,
    nothingOpen,
    showRail,
    showPanel,
    changesView,
    setChangesView,
    layoutShown,
    diffInline,
    shownPullRequestUrl,
    askPullRequestLink,
    guideListed,
    showGuide,
    profileList,
    openProfile,
    sidebarShown,
    showSidebar,
    newWorkspace,
    tiles,
    tileHere,
    boardView,
    focusTile,
    page,
    boardShown,
    agentsView,
    showAgents,
    closeAgents,
    selectedProject,
    showProjectAgents,
    board.layout,
    board.evenOut,
  ]);
  const latestRegistry = useRef(registry);
  useEffect(() => {
    seeChanges.current = () => {
      const command = registry.get("updates.changes");
      if (command?.available !== true) return false;
      command.run();
      return true;
    };
  }, [registry]);
  useEffect(() => {
    latestRegistry.current = registry;
  }, [registry]);
  useEffect(
    () =>
      subscribe("window.settings", () => {
        if (latestRegistry.current.get("settings.show")?.available === true) {
          setPalette(null);
          setPage({ kind: "settings" });
        }
      }),
    [],
  );
  const takeStep = (taken: NextStepKind) => {
    if (taken === "archive") registry.get("workspace.archive")?.run();
    else if (taken === "review") {
      if (toReview !== undefined) openDiff(barView, toReview.path);
    } else if (taken === "merge") {
      if (shownPullRequestUrl !== null) {
        setAsking({
          address: shownPullRequestUrl,
          description: linkSentence,
          returnFocusTo: ["workspace-menu", "about-repo"],
        });
      }
    } else showPanel("ready", changesHere);
  };
  const copyBranch = () => {
    if (sessionHere === undefined) return;
    void invoke("workspaces.copy-branch", { workspace: sessionHere }).then((result) => {
      if (result.ok) notify("Satellite copied the branch name.", "info");
      else notify(result.error.message, "error");
    });
  };
  const setColumn = (side: "sidebar" | "rail", persist: boolean) => (value: number) => {
    update((current) => ({ ...current, columns: { ...current.columns, [side]: value } }), persist);
  };
  const boardTiles: BoardTiles | null = !boardShown
    ? null
    : {
        tiles,
        filled: boardView.filled,
        named: onlyPlace === undefined,
        empty:
          chosen.length === 0
            ? "No agent session is open in any project."
            : "No agent session is open in what the filter shows.",
        onFocus: focusTile,
        onChoose: chooseTile,
        onTakeOff: takeTileOff,
        board,
      };
  const filterRow =
    places === undefined ? null : (
      <AgentsFilter projects={places} agents={agents} chosen={chosen} onChange={changeFilter} />
    );
  const centreEdges = {
    left: sidebarShown ? columns.sidebar + 1 : 9,
    right: railShape === "hidden" ? 9 : columns.rail + 1,
  };
  const pageLook = { shown: shownFrame, covered: modal || palette !== null };
  const frameLook = { ...pageLook, covered: pageLook.covered || settingsShown };
  const showSidebarButton = (
    <CommandButton
      command="sidebar.toggle"
      variant="ghost"
      size="small"
      icon="sidebar"
      label="Show the sidebar"
      tooltip="Show the sidebar"
      expanded={false}
      controls={sidebarId}
      testId="sidebar-show"
      className="flex-none"
    />
  );
  const sidebarLead = sidebarShown ? null : (
    <>
      {showSidebarButton}
      {updateReady !== null && <UpdateMark version={updateReady} />}
    </>
  );
  const centreAlone = () => {
    if (checking) return <ToolCheckCard onClose={closeCheck} />;
    if (projects === undefined) return null;
    return (
      <StartPage
        empty={projects.length === 0}
        canCreate={newWorkspaceIn !== undefined}
        covered={settingsShown}
      />
    );
  };
  const centre = () => {
    if (!checking && boardShown) {
      return (
        <>
          <BoardHeader
            count={filteredTiles.length}
            where={placesWords(filteredTiles.map((tile) => tile.ref.projectId))}
            only={onlyPlace}
            onAll={() => {
              changeFilter([]);
            }}
            railHidden={railShape === "hidden"}
            frame={frameLook}
            edges={centreEdges}
            lead={sidebarLead}
            onBack={closeAgents}
            onView={showAgents}
          />
          {filterRow}
        </>
      );
    }
    if (
      checking ||
      projects === undefined ||
      selectedProject === undefined ||
      selectedWorkspace === undefined
    ) {
      return (
        <>
          <TopRow
            frame={frameLook}
            left={centreEdges.left}
            right={centreEdges.right}
            pad={[16, 10]}
            className="h-12"
          >
            {sidebarLead}
          </TopRow>
          <div className="min-h-0 flex-1">{centreAlone()}</div>
        </>
      );
    }
    if (copyHere !== undefined) {
      const owner = projectOf(copyHere.id);
      const isRoom = copyHere.repository === null;
      return (
        <>
          <CloudHeader
            tile={isRoom && <DeckTile size={14} />}
            name={projects.find(({ id }) => id === owner)?.name ?? selectedProject.name}
            workspace={selectedWorkspace}
            copy={copyHere}
            railHidden={railShape === "hidden"}
            frame={frameLook}
            edges={centreEdges}
            lead={sidebarLead}
          />
          {!sessionsShown && (
            <CloudWaiting
              copy={copyHere}
              onAct={(act) => {
                askAct(copyHere, act, "cloud-header");
              }}
              onKeep={() => {
                keepCopy(copyHere);
              }}
              pageLabel={isRoom ? "Try again" : undefined}
              onShowPage={
                isRoom
                  ? addDeckCopy
                  : owner === undefined
                    ? undefined
                    : () => {
                        addCloudCopy(owner);
                      }
              }
              onConnect={connectCloud}
            />
          )}
        </>
      );
    }
    if (deckHere) {
      return (
        <DeckHeader
          folder={selectedProject.folder}
          processes={processesHere.length}
          onShowProcesses={() => {
            showPanel("running", changesHere);
          }}
          onReveal={revealDeck}
          onAddCloud={
            cloud !== null &&
            !addingDeck &&
            (deckCopy === undefined || (deckCopy.state === "failed" && deckCopy.step === "start"))
              ? addDeckCopy
              : undefined
          }
          railHidden={railShape === "hidden"}
          frame={frameLook}
          edges={centreEdges}
          lead={sidebarLead}
        />
      );
    }
    return (
      <>
        <WorkspaceHeader
          project={selectedProject}
          workspace={selectedWorkspace}
          base={header?.base ?? null}
          lines={barLines}
          linesBase={barView === "branch" ? (barChanges.list?.base ?? null) : null}
          step={step}
          onShowChanges={() => {
            setChangesView(barView);
            showPanel("changes", changesHere);
          }}
          onStep={takeStep}
          onCopyBranch={copyBranch}
          ahead={header === undefined ? selectedWorkspace.ahead : header.ahead}
          behind={header === undefined ? selectedWorkspace.behind : header.behind}
          pullRequest={
            branchHere !== null && shownEntry?.branch === branchHere ? shownPullRequest : null
          }
          processes={processesHere.length}
          onShowProcesses={() => {
            showPanel("running", changesHere);
          }}
          onShowPullRequest={() => {
            showPanel("ready", changesHere);
          }}
          railHidden={railShape === "hidden"}
          frame={frameLook}
          edges={centreEdges}
          lead={sidebarLead}
        />
        {selectedProject.missing !== null && !sessionsShown && (
          <FolderMissing
            name={visibleText(selectedProject.name)}
            parent={visibleText(selectedProject.parent)}
            missing={selectedProject.missing}
            worktrees={selectedProject.worktrees}
            workspaces={
              selectedProject.workspaces.filter(
                (workspace) => workspace.key !== "main" && !workspace.outside,
              ).length
            }
          />
        )}
      </>
    );
  };
  const holderInRail =
    selectedProject === undefined || holderHere === undefined
      ? null
      : {
          label: workspaceLabel(selectedProject, holderHere),
          onGo: () => {
            select({ projectId: selectedProject.id, workspace: holderHere.key });
          },
        };
  const workHere =
    selectedProject === undefined || selectedWorkspace === undefined
      ? undefined
      : sessions.workIn({ projectId: selectedProject.id, workspace: selectedWorkspace.key });
  const leadWorkspace =
    workHere === undefined
      ? undefined
      : selectedProject?.workspaces.find(({ key }) => key === workHere.tab.workspace.workspace);
  const leadHere =
    workHere === undefined || selectedProject === undefined || leadWorkspace === undefined
      ? null
      : {
          session: workHere.tab.name,
          label: workspaceLabel(selectedProject, leadWorkspace),
          active: workHere.active,
          at: workHere.at,
          file: workHere.file,
          onGo: () => {
            select(workHere.tab.workspace);
            sessions.activate(workHere.tab.key);
          },
        };
  const reads = (id: PanelId) => railReads && panels.isOpen(id);
  const copyOwner = copyHere && projectOf(copyHere.id);
  const cloudPanel: PanelView | false = copyHere !== undefined &&
    !signedOut && {
      id: "cloud",
      summary: <CloudSummary copy={copyHere} />,
      body: railOpen && panels.isOpen("cloud") && (
        <CloudPanel
          copy={copyHere}
          onAct={(one) => {
            askAct(copyHere, one, panelHeaderId("cloud"));
          }}
          onKeep={() => {
            keepCopy(copyHere);
          }}
          onSettings={
            copyHere.repository === null
              ? undefined
              : copyOwner !== undefined
                ? () => {
                    setPage({ kind: "repo", projectId: copyOwner, section: "project-cloud" });
                  }
                : alone.has(copyHere.id)
                  ? () => {
                      setPage({ kind: "copy-settings", copyId: copyHere.id });
                    }
                  : undefined
          }
          settings={
            copyHere.repository === null &&
            copyHere.state !== "making" &&
            copyHere.state !== "failed" && (
              <CopySettings
                key={copyHere.id}
                copy={copyHere}
                pro={isPro(cloud)}
                onAct={(act) => {
                  askAct(copyHere, act, panelHeaderId("cloud"));
                }}
                onAskLink={askTerminalLink}
                notify={notify}
              />
            )
          }
        />
      ),
    };
  const placePanels: readonly (PanelView | false)[] =
    changesHere === null || selectedProject === undefined || selectedWorkspace === undefined
      ? []
      : [
          readyListed && {
            id: "ready",
            summary: <ReadySummary entry={shownEntry} />,
            body: reads("ready") && (
              <ReadyView
                key={hereText}
                entry={shownEntry}
                workspace={changesHere}
                onLink={askPullRequestLink}
              />
            ),
          },
          changesListed && {
            id: "changes",
            count: changesCount,
            summary: <ChangesSummary listed={changes} />,
            body: reads("changes") && (
              <ChangesView
                key={hereText}
                workspace={changesHere}
                view={changesView}
                onView={setChangesView}
                listed={changes}
                diff={diff}
                opened={opened}
                onOpen={openDiff}
                review={review}
              />
            ),
          },
          nested.length > 0 &&
            !roomHere && {
              id: "worktrees",
              count: String(nested.length),
              summary: <WorktreesSummary needing={nestedNeeding} />,
              body: reads("worktrees") && (
                <WorktreesPanel
                  project={selectedProject}
                  worktrees={nested}
                  pixelFor={pixelFor}
                  pullRequestFor={pullRequestFor}
                  hasSession={hasSession}
                  onOpen={select}
                />
              ),
            },
          runningListed && {
            id: "running",
            count: String(processesHere.length + moreProcesses),
            summary: <RunningSummary rows={processesHere} />,
            body: reads("running") && (
              <RunningPanel
                rows={processesHere}
                more={moreProcesses}
                inCopy={copyHere !== undefined}
                sessionName={sessionName}
                stopping={processes.stopping}
                problem={stopProblem ?? processes.readProblem}
                onStop={processes.stop}
                onPort={askProcessPort}
              />
            ),
          },
          commitsListed && {
            id: "commits",
            count: commitsCount,
            summary: <CommitsSummary kept={branchChanges.commits} />,
            body: reads("commits") && <CommitsPanel kept={branchChanges.commits} />,
          },
          {
            id: "files",
            summary: uncommittedWords(selectedWorkspace.changed),
            body: (filesShown || fileFront) && (
              <FilesView
                key={hereText}
                workspace={changesHere}
                treeShown={filesShown}
                tabs={{ ...fileTabs, open: openFile }}
                list={uncommittedChanges.list}
                finished={finishedHere}
                paneHost={fileHost}
                onShown={setFileShown}
              />
            ),
          },
        ];

  const panelViews = [cloudPanel, ...placePanels];

  const content = (
    <AgentsProvider value={choices}>
      <CommandsProvider registry={registry}>
        <div
          ref={windowRef}
          data-testid="app-window"
          className="relative flex h-full flex-col bg-win text-fg"
        >
          <div
            data-testid="columns"
            inert={settingsShown}
            className="grid min-h-0 flex-1"
            style={{
              gridTemplateColumns: [
                sidebarShown ? `${String(columns.sidebar)}px` : "",
                "minmax(0,1fr)",
                railShape === "hidden" ? "" : `${String(columns.rail)}px`,
              ].join(" "),
            }}
          >
            <GuideLayer
              step={guide.step === 1 && page?.kind === "new-workspace" ? null : guide.step}
              covered={frameLook.covered}
              focusAsk={guide.focusAsk}
              onNext={guide.next}
              onDone={guide.done}
              onClose={guide.close}
              onUnplaced={guideUnplaced}
            />
            <section
              ref={sidebarRef}
              id={sidebarId}
              hidden={!sidebarShown}
              data-testid="column-sidebar"
              aria-label="Sidebar"
              className="relative flex min-h-0 flex-col bg-win"
            >
              <Sidebar
                projects={projects}
                pinned={pinned}
                selected={tiled ? null : state.selected}
                onSelect={select}
                onShowAgents={showProjectAgents}
                onNewWorkspace={newWorkspace}
                onAddCloudCopy={cloud === null ? undefined : addCloudCopy}
                onCloudAct={askAct}
                onAboutRepo={openAbout}
                onRemove={removeFromWindow}
                onArchive={askArchive}
                onMove={moveProject}
                onPin={pin}
                focusProjectId={focusProjectId}
                pixelFor={pixelFor}
                pullRequestFor={pullRequestFor}
                processesFor={processesFor}
                workingSince={sessions.workingSince}
                unopened={sessions.unopened}
                tabsFor={sessions.agentsOf}
                copyOf={copyOf}
                alone={alone}
                cloning={cloning}
                onClone={cloneCopy}
                onCancelClone={cancelClone}
                onConnect={connectCloud}
                cloudInFront={cloudInFront}
                onSwap={swapPlace}
                frame={frameLook}
                frameRight={width - columns.sidebar}
                updateVersion={updateReady}
                deck={
                  <DeckPlate
                    tabs={sessions.agentsOf(deckPlace)}
                    pixel={pixelFor(deckPlace.projectId, "main")}
                    shown={roomHere && !tiled && page === null && !checking}
                    onOpen={
                      deckCopyInFront === undefined
                        ? showDeck
                        : () => {
                            select(deckCopyRef);
                          }
                    }
                    badge={deckCopyInFront !== undefined}
                    lineEnd={deckCopyInFront && <CopyReadout copy={deckCopyInFront} />}
                    tucked={
                      deckCopy !== undefined && (
                        <TuckedCard
                          name={deckName}
                          testId="deck"
                          copy={deckCopy}
                          cloudInFront={deckCopyInFront !== undefined}
                          branch={null}
                          pixel={pixelFor(otherDeck.projectId, "main")}
                          count={sessions.agentsOf(otherDeck).length}
                          onSwap={
                            deckCopyInFront === undefined
                              ? () => {
                                  select(deckCopyRef);
                                }
                              : showDeck
                          }
                        />
                      )
                    }
                  />
                }
                inboxCount={places === undefined ? 0 : inboxCount(inbox, places)}
                agentsShown={page?.kind === "agents" || (boardShown && page === null && !checking)}
                inboxShown={page?.kind === "inbox"}
              />
              <ColumnDivider
                side="left"
                value={columns.sidebar}
                min={interfaceLimits.sidebar.min}
                max={reachable.sidebar}
                onChange={setColumn("sidebar", false)}
                onCommit={setColumn("sidebar", true)}
                testId="divider-sidebar"
              />
              {folderOver === "sidebar" && (
                <DropTarget label={folderDropLabel} testId="drop-folder" />
              )}
            </section>
            <main
              ref={centreRef}
              data-testid="column-centre"
              aria-label="Workspace"
              className={`relative my-2 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[10px] border border-line bg-bg ${sidebarShown ? "" : "ml-2"} ${railShape === "hidden" ? "mr-2" : ""}`}
            >
              {page?.kind === "inbox" ? (
                <InboxPage
                  rows={inbox}
                  projects={places ?? []}
                  isCloud={(projectId) => cloudPlaces.copies.has(projectId)}
                  tileOf={(projectId) => projectOf(projectId) ?? projectId}
                  onOpen={(target) => {
                    setPage(null);
                    openFromInbox(target);
                  }}
                  onDismiss={dismiss}
                  onBack={closePage}
                  start={sidebarLead}
                  frame={frameLook}
                  edges={centreEdges}
                />
              ) : page?.kind === "agents" ? (
                <AgentsPage
                  agents={
                    chosen.length === 0
                      ? agents
                      : agents.filter((agent) => chosen.includes(agent.ref.projectId))
                  }
                  every={agents}
                  projects={places ?? []}
                  chosen={chosen}
                  onFilter={changeFilter}
                  onOpen={openAgent}
                  onView={showAgents}
                  onBack={closePage}
                  start={sidebarLead}
                  frame={frameLook}
                  edges={centreEdges}
                />
              ) : pageAlone !== undefined ? (
                <CopySettingsPage
                  key={pageAlone.id}
                  copy={pageAlone}
                  pro={isPro(cloud)}
                  onAct={(act) => {
                    askAct(pageAlone, act, "project-settings-back");
                  }}
                  onAskLink={askTerminalLink}
                  notify={notify}
                  onAgents={showProjectAgents}
                  onBack={closePage}
                  start={sidebarLead}
                  frame={frameLook}
                  edges={centreEdges}
                />
              ) : pageRepo !== undefined ? (
                <ProjectSettings
                  key={`${pageRepo.id}/${pageSection ?? ""}`}
                  section={pageSection}
                  cloud={
                    pageCopy !== undefined && (
                      <CopySettings
                        key={pageCopy.id}
                        copy={pageCopy}
                        pro={isPro(cloud)}
                        onAct={(act) => {
                          askAct(pageCopy, act, "project-settings-back");
                        }}
                        onAskLink={askTerminalLink}
                        notify={notify}
                      />
                    )
                  }
                  project={pageRepo}
                  sessions={runningHere(pageRepo, openAgents, () => 0).sessions}
                  onShowAgents={() => {
                    showProjectAgents(pageRepo.id);
                  }}
                  onRemove={() => {
                    askRemove(pageRepo);
                  }}
                  profile={
                    <ProjectProfile
                      project={pageRepo}
                      running={runningIn(pageRepo.id)}
                      onUse={async (profileId) => {
                        const failed = await switchProfile(pageRepo.id, profileId);
                        if (failed !== null) notify(failed, "error");
                      }}
                      onEdit={openProfile}
                      onAskLink={askTerminalLink}
                      notify={notify}
                    />
                  }
                  onBack={closePage}
                  start={sidebarLead}
                  frame={frameLook}
                  edges={centreEdges}
                />
              ) : page?.kind === "profile" ? (
                <ProfilePage
                  key={page.key}
                  id={page.id}
                  projects={projects ?? []}
                  runningIn={runningIn}
                  onRestart={restartProjects}
                  onBack={showProfiles}
                  onAskLink={askTerminalLink}
                  notify={notify}
                  start={sidebarLead}
                  frame={frameLook}
                  edges={centreEdges}
                />
              ) : page?.kind === "new-workspace" ? (
                <NewWorkspacePage
                  key={page.projectId}
                  onBusy={setCreating}
                  onShowAgents={showProjectAgents}
                  projects={projects ?? []}
                  first={page.projectId}
                  onBack={closePage}
                  start={sidebarLead}
                  agent={lastAgent.agent}
                  onCreated={created}
                  full={sessions.connected >= tabLimit ? tabLimitSentence : null}
                  frame={frameLook}
                  edges={centreEdges}
                />
              ) : page?.kind === "cloud-copy" && cloud !== null && cloudProject !== undefined ? (
                <AddCloudCopyPage
                  key={page.projectId}
                  project={cloudProject}
                  cloud={cloud}
                  onBack={closePage}
                  onSettings={() => {
                    setPage({ kind: "settings", section: "settings-cloud" });
                  }}
                  onShowAgents={showProjectAgents}
                  onAskLink={askTerminalLink}
                  notify={notify}
                  start={sidebarLead}
                  frame={frameLook}
                  edges={centreEdges}
                />
              ) : (
                centre()
              )}
              <div
                hidden={!sessionsShown || (page !== null && !settingsShown)}
                className="flex min-h-0 flex-1 flex-col"
              >
                <OfferedAgentsProvider value={tiled ? null : choicesHere}>
                  <SessionsPane
                    agent={agentHere.agent}
                    onAgentUsed={agentUsed}
                    sessions={sessions}
                    selected={sessionsShown ? (sessionHere ?? null) : null}
                    holder={holderInRail}
                    lead={leadHere}
                    tiled={sessionsShown ? boardTiles : null}
                    files={centreFiles}
                    fileHost={setFileHost}
                    diffPane={
                      diff !== null && (
                        <DiffPane
                          key={hereText}
                          diff={diff}
                          listed={changesIn[diff.view]}
                          front={diffShown}
                          inline={diffInline}
                          onInline={setDiffInline}
                          onNarrow={setDiffNarrow}
                          review={review}
                          notes={paneNotes}
                        />
                      )
                    }
                    viewPane={
                      <ExtensionSlot
                        shown={
                          viewFront !== undefined && sessionsShown && page === null && !tiled
                            ? {
                                id: `${hereText ?? ""} ${viewFront.key} ${viewFront.version}`,
                                view: viewFront,
                              }
                            : undefined
                        }
                        ground="bg"
                        context={viewContext}
                        host={frameHost}
                        reloads={
                          viewFront === undefined ? 0 : (viewReloads.get(viewFront.key) ?? 0)
                        }
                        testId="centre-view"
                      />
                    }
                    onSessionsFront={showSessions}
                    closing={closing.checking}
                    onCloseSession={askToCloseSession}
                    onMoveSession={moveSession}
                    resumeAllowed={guide.step === null && !checking}
                    onAskLink={askTerminalLink}
                    onAskPaste={askPaste}
                    notify={notify}
                    card={cardSlot}
                    onScreen={setOnScreenTabs}
                    isCovered={!paneShown}
                  />
                </OfferedAgentsProvider>
              </div>
              {places !== undefined && (
                <AnswerCard
                  turn={turn}
                  waiting={waitingTabs}
                  projects={places}
                  onSlot={setCardSlot}
                  onOpenWorkspace={openFromInbox}
                  onDismiss={dismiss}
                />
              )}
              {folderOver === "centre" && (
                <DropTarget label={folderDropLabel} testId="drop-folder" />
              )}
            </main>
            <section
              data-testid="column-rail"
              aria-label="Rail"
              hidden={railShape === "hidden"}
              className="relative flex min-h-0 flex-col bg-win"
            >
              <Rail
                tabs={copyHere === undefined ? railViews : []}
                tab={copyHere === undefined ? (railView?.key ?? workspaceTab) : workspaceTab}
                onTab={showRailTab}
                viewPane={
                  <ExtensionSlot
                    shown={
                      railViewShown === undefined
                        ? undefined
                        : {
                            id: `${railViewShown.key} ${railViewShown.version}`,
                            view: railViewShown,
                          }
                    }
                    ground="win"
                    context={viewContext}
                    host={frameHost}
                    reloads={railView === undefined ? 0 : (viewReloads.get(railView.key) ?? 0)}
                    testId="rail-view"
                  />
                }
                frame={frameLook}
                frameLeft={width - columns.rail}
                folded={railShape === "folded"}
                open={railOpen}
                needsYou={
                  changesHere !== null &&
                  pixelFor(changesHere.projectId, changesHere.workspace) === "needs-you"
                }
                holder={holderInRail}
                title={roomHere ? "Deck" : "Workspace"}
                place={railPlace}
                settled={
                  panels.settled &&
                  (roomHere ||
                    copyHere !== undefined ||
                    (answerHere !== null && branchChanges.list !== undefined))
                }
                views={panelViews}
                panels={panels}
              />
              {railOpen && (
                <ColumnDivider
                  side="right"
                  value={columns.rail}
                  min={interfaceLimits.rail.min}
                  max={reachable.rail}
                  onChange={setColumn("rail", false)}
                  onCommit={setColumn("rail", true)}
                  testId="divider-rail"
                />
              )}
            </section>
          </div>
          {palette !== null && (
            <Palette
              mode={palette}
              onClose={() => {
                setPalette(null);
              }}
              switcher={switcher}
              onOpenWorkspace={select}
              files={fileSearch.search}
              onOpenFile={openFound}
              onQuery={fileSearch.ask}
            />
          )}
          {archiving !== null && (
            <ArchiveDialog
              key={`${archiving.project.id}-${archiving.workspace.key}`}
              project={archiving.project}
              workspace={archiving.workspace}
              onClose={closeArchive}
              onArchived={archived}
            />
          )}
          {archivingMerged !== null && (
            <ArchiveMergedDialog
              merged={archivingMerged}
              onClose={closeArchiveMerged}
              onArchived={({ project, workspace }) => {
                leaveArchived(project.id, workspace.key);
              }}
              onFinished={archivedMerged}
            />
          )}
          {removing !== null && (
            <RemoveProjectDialog
              key={removing.projectId}
              projectId={removing.projectId}
              name={removing.name}
              sessions={removing.sessions}
              processes={removing.processes}
              onClose={closeRemoving}
              onRemove={() => {
                setRemoving(null);
                setChecking(false);
                void removeProject(removing.projectId, removing.name, removing.worktrees);
              }}
            />
          )}
          {settingsShown && (
            <SettingsPage
              theme={state.theme}
              onTheme={(theme) => {
                update((current) => ({ ...current, theme }), true);
              }}
              notifications={state.notifications}
              onNotifications={(on) => {
                update((current) => ({ ...current, notifications: on }), true);
              }}
              answerCards={state.answerCards}
              onAnswerCards={(on) => {
                update((current) => ({ ...current, answerCards: on }), true);
              }}
              updates={updates}
              updateChecks={state.updates}
              onUpdateChecks={(on) => {
                update((current) => ({ ...current, updates: on }), true);
              }}
              agents={customAgents}
              onAgents={setCustomAgents}
              guideReady={guideListed}
              onShowGuide={() => {
                setPage(null);
                showSidebar();
                showGuide();
              }}
              onLink={askAboutLink}
              projectCount={projects?.length ?? 0}
              onNewProfile={() => {
                openProfile(null);
              }}
              onEditProfile={openProfile}
              onAskLink={askTerminalLink}
              notify={notify}
              section={page.section}
              onClose={closePage}
              frame={pageLook}
              sidebar={sidebarShown ? columns.sidebar : interfaceLimits.sidebar.initial}
              fallback={sidebarShown ? "sidebar-settings" : "sidebar-show"}
            />
          )}
          {asking !== null && (
            <LinkDialog
              key={asking.address}
              address={asking.address}
              description={asking.description}
              returnFocusTo={asking.returnFocusTo}
              onClose={(opened) => {
                if (!opened) asking.onCancel?.();
                closeLink();
              }}
              notify={notify}
            />
          )}
          {pasting !== null && (
            <PasteDialog
              text={pasting.text}
              onClose={closePaste}
              returnFocusTo="terminal"
              onConfirm={() => {
                pasting.paste();
                closePaste();
              }}
            />
          )}
          {askedAct !== null && askedCopy !== undefined && (
            <CloudActDialog
              copy={askedCopy}
              act={askedAct.act}
              returnFocusTo={askedAct.returnFocusTo}
              onClose={() => {
                setAskedAct(null);
              }}
              pro={isPro(cloud)}
              onConfirm={(size) => {
                actOn(askedCopy, askedAct.act, size);
              }}
            />
          )}
          {closing.question !== null && (
            <CloseSessionDialog
              key={closing.question.tab.terminalId}
              program={closing.question.tab.program}
              agentName={closing.question.tab.agentName}
              name={closing.question.tab.name}
              place={closingPlace(
                closing.question.tab.workspace,
                page === null && boardTiles === null ? sessionHere : undefined,
                places ?? [],
              )}
              facts={closing.question.facts}
              onClose={closing.cancel}
              onConfirm={closing.confirm}
            />
          )}
          <span role="status" data-testid="session-moved" className="sr-only">
            <span key={sessionMoved.count}>{sessionMoved.text}</span>
          </span>
          <span role="status" data-testid="changes-moved" className="sr-only">
            <span key={review.said.count}>{review.said.text}</span>
          </span>
          <div role="status" data-stays-live="" className="absolute">
            {toast !== undefined && (
              <Toast
                key={toast.id}
                message={toast.message}
                tone={toast.tone}
                action={toast.action}
                onDismiss={dismissToast}
              />
            )}
          </div>
        </div>
      </CommandsProvider>
    </AgentsProvider>
  );
  return (
    <LooksProvider
      projects={projects}
      copies={cloudPlaces.places}
      ownerOf={projectOf}
      notify={notify}
    >
      <ProfilesProvider value={profileList}>{content}</ProfilesProvider>
    </LooksProvider>
  );
}
