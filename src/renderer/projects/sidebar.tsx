import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import type {
  CloudCopyView,
  ProjectView,
  PullRequestFound,
  WorkspaceKey,
  WorkspaceRef,
  WorkspaceView,
} from "../../shared/bridge-contract.ts";
import { CommandRow } from "../commands/command-row.tsx";
import { CommandButton } from "../commands/commands-context.tsx";
import { UpdateMark } from "../updates/update-mark.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { rowLook, rowRing } from "../ui/row-look.ts";
import { useSharedNow } from "../ui/shared-now.ts";
import { Tooltip } from "../ui/tooltip.tsx";
import { withUniqueTestIds } from "../ui/unique-test-ids.ts";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import { WorkspaceIcon } from "../ui/workspace-icon.tsx";
import { ProfileLetter } from "../ui/profile-mark.tsx";
import { ProjectTile } from "../ui/project-tile.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { mostUrgentPixel, pixelLabel } from "../sessions/session-pixel.ts";
import { repeatedNames, shownParent } from "../../shared/project-names.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { checksState, readoutLabel } from "../pull-request/pull-request-words.ts";
import { useProfiles } from "../profiles/use-profiles.tsx";
import { ProjectMenu, type CloneAct } from "./project-menu.tsx";
import { readsReady, rowPixel, rowReadout } from "./row-readout.ts";
import { ageReadout, countLabel } from "../processes/process-words.ts";
import { counted, uncommittedLabel } from "./worktree-words.ts";
import { workspaceLabel } from "./use-projects.ts";
import { holderOf } from "./workspace-groups.ts";
import { plateRows } from "./plate-rows.ts";
import { plateLine } from "../deck/deck-line.ts";
import { Plate } from "../ui/plate.tsx";
import { cloudPlace } from "../cloud/cloud-places.ts";
import { stateNames, type CopyAct } from "../cloud/cloud-words.ts";
import { CopyReadout, CloudBadge, TuckedCard } from "../cloud/tucked-card.tsx";
import type { SessionTab } from "../sessions/use-sessions.ts";

interface SidebarProps {
  projects: readonly ProjectView[] | undefined;
  pinned: ReadonlySet<string>;
  selected: WorkspaceRef | null;
  onSelect: (ref: WorkspaceRef) => void;
  onShowAgents: (projectId: string) => void;
  onNewWorkspace: (projectId: string) => void;
  onAddCloudCopy: ((projectId: string) => void) | undefined;
  onCloudAct: (copy: CloudCopyView, act: CopyAct, returnFocusTo: string) => void;
  onAboutRepo: (project: ProjectView) => void;
  onRemove: (project: ProjectView) => void;
  onArchive: (project: ProjectView, workspace: WorkspaceView) => void;
  onMove: (projectId: string, before: string | null, pinned: boolean) => void;
  onPin: (projectId: string, pinned: boolean) => void;
  focusProjectId: string | undefined;
  pixelFor: (projectId: string, workspace: WorkspaceKey) => PixelState;
  pullRequestFor: (ref: WorkspaceRef) => PullRequestFound | null;
  processesFor: (ref: WorkspaceRef) => number;
  workingSince: (ref: WorkspaceRef) => number | undefined;
  unopened: (ref: WorkspaceRef) => boolean;
  tabsFor: (ref: WorkspaceRef) => readonly SessionTab[];
  copyOf: ReadonlyMap<string, CloudCopyView>;
  alone: ReadonlyMap<string, CloudCopyView>;
  cloning: { id: string; name: string } | null;
  onClone: (copy: CloudCopyView) => void;
  onCancelClone: () => void;
  held: boolean;
  onConnect: (() => void) | undefined;
  cloudInFront: (projectId: string) => boolean;
  onSwap: (projectId: string, toCloud: boolean) => void;
  deck: ReactNode;
  limits: ReactNode;
  inboxCount: number;
  agentsShown: boolean;
  inboxShown: boolean;
  frameRight: number;
  updateVersion: string | null;
  frame: Frame;
}
interface RowProps {
  project: ProjectView;
  workspace: WorkspaceView;
  testId: string | undefined;
  current: boolean;
  focus: boolean;
  pixel: PixelState;
  pullRequest: PullRequestFound | null;
  processes: number;
  workingSince: number | undefined;
  unopened: boolean;
  onSelect: () => void;
  onArchive: () => void;
  holder?: string | undefined;
  indented: boolean;
}
interface ProjectRow {
  project: ProjectView;
  testId: string;
  newWorkspaceTestId: string;
  workspaceTestIds: string[];
  showParent: boolean;
  pinned: boolean;
}
interface ProjectGroup {
  pinned: boolean;
  label: string;
  rows: ProjectRow[];
}
interface DropSpot {
  pinned: boolean;
  before: string | null;
}

const projectDrag = "application/x-satellite-project";
const hoverAction =
  "opacity-0 touch:opacity-100 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 group-has-[[data-popup-open]]:opacity-100";
const caretReveal =
  "opacity-0 touch:opacity-100 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100";
const hoverDrop =
  "touch:hidden group-hover:hidden group-has-[:focus-visible]:hidden group-has-[[data-popup-open]]:hidden";
const actionRoom =
  "touch:min-w-[52px] group-hover:min-w-[52px] group-has-[:focus-visible]:min-w-[52px] group-has-[[data-popup-open]]:min-w-[52px]";
const actionRoomFolding =
  "touch:min-w-[74px] group-hover:min-w-[74px] group-has-[:focus-visible]:min-w-[74px] group-has-[[data-popup-open]]:min-w-[74px]";
const stateTones: Partial<Record<PixelState, string>> = {
  "needs-you": "text-sigfg",
  done: "text-lilacfg",
};

function readoutParts(
  workspace: WorkspaceView,
  pullRequest: PullRequestFound | null,
  pixel: PixelState,
  processes: number,
): string[] {
  const ahead = counted(workspace.ahead);
  const behind = counted(workspace.behind);
  const changed = counted(workspace.changed);
  return [
    ahead === undefined ? undefined : `${ahead} ahead`,
    behind === undefined ? undefined : `${behind} behind`,
    changed === undefined ? undefined : uncommittedLabel(changed),
    pullRequest === null ? undefined : readoutLabel(pullRequest),
    readsReady(pullRequest, pixel) ? "nothing blocks the merge" : undefined,
    processes > 0 ? countLabel(processes) : undefined,
  ].filter((part) => part !== undefined);
}

function TurnTime({ since, testId }: { since: number; testId: string | undefined }) {
  const now = useSharedNow();
  return <span data-testid={testId}>{ageReadout(Math.max(0, now - since))}</span>;
}

function Readout({
  workspace,
  pullRequest,
  pixel,
  processes,
  workingSince,
  testId,
  givesWay,
}: {
  workspace: WorkspaceView;
  pullRequest: PullRequestFound | null;
  pixel: PixelState;
  processes: number;
  workingSince: number | undefined;
  testId: string | undefined;
  givesWay: boolean;
}) {
  const ahead = counted(workspace.ahead);
  const state = rowPixel(pullRequest, pixel);
  const kind = rowReadout(pullRequest, pixel, processes, ahead !== undefined);
  const shown =
    state === "done" ? (
      <span
        data-testid={testId === undefined ? undefined : `${testId}-done`}
        className="text-lilacfg"
      >
        Done
      </span>
    ) : state === "working" && workingSince !== undefined ? (
      <TurnTime since={workingSince} testId={testId === undefined ? undefined : `${testId}-turn`} />
    ) : kind === "merged" ? (
      <span data-testid={testId === undefined ? undefined : `${testId}-pull-request`}>Merged</span>
    ) : kind === "ready" && pullRequest !== null ? (
      <span
        data-testid={testId === undefined ? undefined : `${testId}-pull-request`}
        data-number={pullRequest.number}
        data-state="ready"
      >
        Ready
      </span>
    ) : kind === "number" && pullRequest !== null ? (
      <span
        data-testid={testId === undefined ? undefined : `${testId}-pull-request`}
        data-number={pullRequest.number}
        data-checks={checksState(pullRequest.counts)}
      >
        #{pullRequest.number}
      </span>
    ) : kind === "processes" ? (
      <span
        data-testid={testId === undefined ? undefined : `${testId}-processes`}
        className="flex items-center gap-[3px]"
      >
        <Icon name="running" size={11} />
        {processes}
      </span>
    ) : kind === "ahead" ? (
      <span>↑{ahead}</span>
    ) : null;
  if (shown === null) return null;
  return (
    <span
      data-testid={testId === undefined ? undefined : `${testId}-meta`}
      aria-hidden="true"
      className={`ml-auto flex flex-none items-center pl-2 font-pixel text-[11px] text-dim uppercase ${givesWay ? "touch:invisible group-hover:invisible group-has-[:focus-visible]:invisible" : ""}`}
    >
      {shown}
    </span>
  );
}

function ProjectReadout({
  main,
  counted: rows,
  pixel,
  missing,
  testId,
}: {
  main: RowProps;
  counted: readonly RowProps[];
  pixel: PixelState;
  missing: boolean;
  testId: string;
}) {
  if (!missing && pixel === "idle") return <Readout {...main} givesWay={false} />;
  const since = rows.flatMap((row) => row.workingSince ?? []);
  return (
    <span
      data-testid={`${testId}-state`}
      aria-hidden="true"
      className={`ml-auto flex flex-none items-center gap-[5px] font-pixel text-[11px] uppercase ${(missing ? undefined : stateTones[pixel]) ?? "text-dim"}`}
    >
      {missing ? (
        "Missing"
      ) : (
        <>
          <StatusPixel state={pixel} size={6} testId={`${testId}-pixel`} />
          {pixel === "working" && since.length > 0 ? (
            <TurnTime since={Math.min(...since)} testId={`${testId}-turn`} />
          ) : pixel === "ready" ? (
            "Ready"
          ) : (
            pixelLabel(pixel)
          )}
        </>
      )}
    </span>
  );
}

function Caret({ folded }: { folded: boolean }) {
  return (
    <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden="true" className="flex-none">
      <path
        d={folded ? "M2.8 1.8v4.4L5.4 4z" : "M1.8 2.8h4.4L4 5.4z"}
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function projectRows(
  projects: readonly ProjectView[],
  pinned: ReadonlySet<string>,
): ProjectRow[] {
  const repeated = repeatedNames(projects);
  const rows = withUniqueTestIds(
    projects.map((project) => ({ project, testId: `project-${project.name}` })),
  );
  const workspaceIds = withUniqueTestIds(
    projects.flatMap((project) =>
      project.workspaces.map((workspace) => ({
        projectId: project.id,
        testId: `workspace-${project.name}-${workspace.name ?? "main"}`,
      })),
    ),
  );
  return rows.map((row) => ({
    ...row,
    newWorkspaceTestId: `new-workspace-${row.testId.slice("project-".length)}`,
    workspaceTestIds: workspaceIds
      .filter((workspace) => workspace.projectId === row.project.id)
      .map((workspace) => workspace.testId),
    showParent: shownParent(row.project, repeated) !== undefined,
    pinned: pinned.has(row.project.id),
  }));
}

function WorkspaceRow({
  project,
  workspace,
  testId,
  current,
  focus,
  pixel,
  pullRequest,
  processes,
  workingSince,
  unopened,
  onSelect,
  onArchive,
  holder,
  indented,
}: RowProps) {
  const archivable = workspace.key !== "main" && !workspace.outside && project.missing === null;
  const shown = rowPixel(pullRequest, pixel);
  const summary = [
    ...(holder === undefined ? [] : [`Inside ${visibleText(holder)}`]),
    ...readoutParts(workspace, pullRequest, pixel, processes),
  ].join(", ");
  const tone = workspace.key === "main" ? "text-dim" : "text-fg2";
  return (
    <div
      className={`group relative flex h-7 items-center touch:h-11 gap-[6px] pr-2 whitespace-nowrap text-[13px] ${indented ? "pl-[37px]" : "pl-[18px]"} ${archivable ? "hover:pr-8 has-[:focus-visible]:pr-8" : ""} ${current ? "text-fg" : tone} ${rowLook(current)}`}
    >
      <Tooltip text={summary === "" ? undefined : summary}>
        <button
          type="button"
          data-testid={testId}
          autoFocus={focus}
          aria-current={current ? "true" : undefined}
          onClick={onSelect}
          className="flex min-w-0 items-center gap-[7px] outline-none after:absolute after:inset-0 after:rounded-[6px] after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
        >
          <WorkspaceIcon
            state={shown}
            testId={testId === undefined ? undefined : `${testId}-status`}
            label={pixelLabel(shown)}
          />
          <span
            dir="ltr"
            className={`min-w-0 truncate [unicode-bidi:isolate] ${unopened ? "font-semibold text-fg" : current ? "font-medium" : ""}`}
          >
            <VisibleName text={workspaceLabel(project, workspace)} />
          </span>
          {summary !== "" && (
            <span
              data-testid={testId === undefined ? undefined : `${testId}-summary`}
              className="sr-only"
            >
              {summary}
            </span>
          )}
        </button>
      </Tooltip>
      <Readout
        workspace={workspace}
        pullRequest={pullRequest}
        pixel={pixel}
        processes={processes}
        workingSince={workingSince}
        testId={testId}
        givesWay={archivable}
      />
      {archivable && (
        <span className={`absolute inset-y-0 right-[2px] flex items-center ${hoverAction}`}>
          <Button
            variant="ghost"
            size="small"
            icon="archive"
            label={`Archive ${workspaceLabel(project, workspace)}`}
            tooltip="Archive this workspace"
            testId={testId === undefined ? undefined : `archive-${testId}`}
            onClick={onArchive}
          />
        </span>
      )}
    </div>
  );
}

function MergedRows({
  rows,
  testId,
  name,
  opened,
  onToggle,
}: {
  rows: readonly RowProps[];
  testId: string;
  name: string;
  opened: boolean;
  onToggle: (open: boolean) => void;
}) {
  const listId = useId();
  const open = opened || rows.some(({ current }) => current);
  const count = rows.length === 1 ? "1 merged worktree" : `${String(rows.length)} merged worktrees`;
  return (
    <li>
      <button
        type="button"
        data-testid={`${testId}-merged`}
        aria-expanded={open}
        aria-controls={listId}
        aria-label={open ? `Fold the ${count} in ${name}` : `Show the ${count} in ${name}`}
        onClick={() => {
          onToggle(!open);
        }}
        className={`flex h-[26px] w-full items-center gap-[6px] text-left ${rows[0]?.indented === true ? "pl-[40px]" : "pl-[21px]"} text-[12px] text-dim hover:text-fg2 ${rowLook(false)} ${rowRing}`}
      >
        <Caret folded={!open} />
        {rows.length} merged
      </button>
      <ul id={listId} hidden={!open} className="mt-px flex flex-col gap-px">
        {rows.map((row) => (
          <li key={row.workspace.key}>
            <WorkspaceRow {...row} />
          </li>
        ))}
      </ul>
    </li>
  );
}

export function InboxButton({ count, shown }: { count: number; shown: boolean }) {
  const waiting = count === 0 ? "nothing waiting" : `${String(count)} waiting`;
  const look = shown ? "bg-sel text-fg" : count > 0 ? "text-fg2" : "text-dim";
  return (
    <span data-guide="inbox" className="relative flex flex-none">
      <CommandButton
        command="inbox.show"
        variant="ghost"
        icon="inbox"
        label={`Inbox, ${waiting}`}
        tooltip="Show Inbox"
        testId="inbox-open"
        className={look}
      />
      {count > 0 && (
        <span
          data-testid="inbox-count"
          aria-hidden="true"
          className="pointer-events-none absolute -top-px -right-[3px] h-[15px] min-w-[15px] rounded-full bg-signal px-1 text-center font-pixel text-[10px] leading-[15px] text-on-signal ring-2 ring-side"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </span>
  );
}

function QuietRow({
  testId,
  label,
  tooltip,
  focus,
  current,
  tile,
  name,
  branch,
  readout,
  status,
  mark,
  actions,
  onOpen,
}: {
  testId: string | undefined;
  label: string;
  tooltip: string | undefined;
  focus: boolean;
  current: boolean;
  tile: ReactNode;
  name: ReactNode;
  branch: ReactNode;
  readout: ReactNode;
  status: { "data-testid": string | undefined; "data-state": PixelState | undefined };
  mark: ReactNode;
  actions: ReactNode;
  onOpen: () => void;
}) {
  return (
    <div
      className={`group relative flex h-7 items-center touch:h-11 gap-2 px-[11px] text-[13px] whitespace-nowrap ${current ? "text-fg" : "text-fg2"} ${rowLook(current)}`}
    >
      <Tooltip text={tooltip}>
        <button
          type="button"
          data-testid={testId}
          aria-current={current ? "true" : undefined}
          aria-label={label}
          autoFocus={focus}
          onClick={onOpen}
          className={`absolute inset-0 rounded-[6px] ${rowRing}`}
        />
      </Tooltip>
      <span className="pointer-events-none flex">{tile}</span>
      <span {...status} className="pointer-events-none flex min-w-0 flex-1 items-center gap-[6px]">
        <span className="min-w-0 truncate">{name}</span>
        <span className={`contents ${hoverDrop}`}>{branch}</span>
      </span>
      <span className={`pointer-events-none flex flex-none ${actionRoom}`}>
        <span className={`flex ${hoverDrop}`}>{readout}</span>
      </span>
      {mark}
      <span
        className={`absolute inset-y-0 z-[1] flex items-center ${mark === false ? "right-[5px]" : "right-[31px]"}`}
      >
        {actions}
      </span>
    </div>
  );
}

export function ProjectRows({
  row: { project: local, testId, workspaceTestIds, showParent, pinned },
  folded,
  onFold,
  selected,
  onSelect,
  onArchive,
  focus,
  pixelFor,
  pullRequestFor,
  processesFor,
  workingSince,
  unopened,
  tabsFor,
  copy,
  cloning,
  inCloud,
  badge,
  onSwap,
  menu,
}: {
  row: ProjectRow;
  folded: boolean;
  onFold: (folded: boolean) => void;
  selected: WorkspaceRef | null;
  onSelect: (ref: WorkspaceRef) => void;
  onArchive: SidebarProps["onArchive"];
  focus: boolean;
  pixelFor: SidebarProps["pixelFor"];
  pullRequestFor: SidebarProps["pullRequestFor"];
  processesFor: SidebarProps["processesFor"];
  workingSince: SidebarProps["workingSince"];
  unopened: SidebarProps["unopened"];
  tabsFor: SidebarProps["tabsFor"];
  copy: CloudCopyView | undefined;
  cloning: boolean;
  inCloud: boolean;
  badge: boolean;
  onSwap: (() => void) | undefined;
  menu: ReactNode;
}) {
  const project = inCloud && copy !== undefined ? cloudPlace(copy) : local;
  const name = visibleText(local.name);
  const listId = useId();
  const [mergedOpen, setMergedOpen] = useState(false);
  const missing = project.missing !== null;
  const profile = useProfiles().profileOf(project.id);
  const other = inCloud ? local : copy && cloudPlace(copy);
  const otherTabs =
    other?.workspaces.flatMap(({ key }) => tabsFor({ projectId: other.id, workspace: key })) ?? [];
  const otherMain = inCloud ? local.workspaces.find(({ key }) => key === "main") : undefined;
  const here = selected?.projectId === project.id ? selected.workspace : undefined;
  const rowFor = (each: WorkspaceView): RowProps => {
    const ref = { projectId: project.id, workspace: each.key };
    const holder = holderOf(project.workspaces, each);
    return {
      holder: holder === undefined ? undefined : workspaceLabel(project, holder),
      project,
      workspace: each,
      testId: inCloud
        ? `cloud-${testId}-${each.key}`
        : workspaceTestIds[project.workspaces.indexOf(each)],
      current: here === each.key,
      focus: false,
      pixel: pixelFor(project.id, each.key),
      pullRequest: pullRequestFor(ref),
      processes: processesFor(ref),
      workingSince: workingSince(ref),
      unopened: unopened(ref),
      onSelect: () => {
        onSelect(ref);
      },
      onArchive: () => {
        onArchive(project, each);
      },
      indented: !pinned,
    };
  };
  const all = project.workspaces.map(rowFor);
  const main = all.find(({ workspace }) => workspace.key === "main");
  const open = pinned ? !folded : here !== undefined;
  const { shown, merged, hidden } = plateRows(
    all,
    ({ pullRequest, pixel }) => pullRequest?.state === "merged" && pixel === "idle",
    open,
  );
  const foldable = pinned && project.workspaces.length > 1;
  const mainRef = { projectId: project.id, workspace: "main" as const };
  const tabs = tabsFor(mainRef);
  const counted = main === undefined ? hidden : [main, ...hidden];
  const pixel = mostUrgentPixel(counted.map((each) => rowPixel(each.pullRequest, each.pixel)));
  const asking = counted.find((each) => rowPixel(each.pullRequest, each.pixel) === pixel);
  const state = pixelLabel(pixel);
  const hiddenState =
    state === undefined || asking === undefined || asking === main
      ? undefined
      : `${state} in ${workspaceLabel(project, asking.workspace)}`;
  const branch =
    main === undefined || (inCloud && main.workspace.branch === null)
      ? null
      : workspaceLabel(project, main.workspace);
  const summary = [
    tabs.length === 0 ? undefined : plateLine(tabs).text,
    ...(main === undefined
      ? []
      : readoutParts(main.workspace, main.pullRequest, main.pixel, main.processes)),
    hidden.length === 0
      ? undefined
      : hidden.length === 1
        ? "1 workspace folded"
        : `${String(hidden.length)} workspaces folded`,
  ].filter((part) => part !== undefined);
  const label = [
    local.name,
    inCloud ? "Cloud" : undefined,
    inCloud && copy !== undefined ? stateNames[copy.state] : undefined,
    cloning ? "cloning" : undefined,
    showParent ? project.parent : undefined,
    profile === undefined ? undefined : `${profile.name} profile`,
    missing ? "missing" : (hiddenState ?? state),
    branch === null ? undefined : `on ${branch}`,
    ...summary,
  ]
    .filter((part) => part !== undefined)
    .map(visibleText)
    .join(", ");
  const tip = [hiddenState, ...summary].filter((part) => part !== undefined);
  const head = {
    testId: main?.testId,
    label,
    tooltip: tip.length === 0 ? undefined : tip.map(visibleText).join(", "),
    focus,
    onOpen: () => {
      onSelect(mainRef);
    },
  };
  const status = {
    "data-testid": main?.testId === undefined ? undefined : `${main.testId}-status`,
    "data-state": main === undefined ? undefined : rowPixel(main.pullRequest, main.pixel),
  };
  const title = (
    <>
      <VisibleName text={local.name} />
      {showParent && (
        <span className="ml-2 font-medium text-dim">
          <VisibleName text={project.parent} />
        </span>
      )}
    </>
  );
  const branchName = (look: string) =>
    branch !== null && (
      <span
        data-testid={main?.testId === undefined ? undefined : `${main.testId}-branch`}
        dir="ltr"
        className={`truncate font-mono text-[11px] [unicode-bidi:isolate] ${look}`}
      >
        <VisibleName text={branch} />
      </span>
    );
  const hasReadout = inCloud || missing || pixel !== "idle";
  const readout =
    cloning && pixel === "idle" ? (
      <span data-testid="clone-readout" className="font-pixel text-[11px] text-dim uppercase">
        Cloning
      </span>
    ) : inCloud && copy !== undefined && pixel === "idle" ? (
      <CopyReadout copy={copy} />
    ) : (
      main !== undefined && (
        <ProjectReadout
          main={main}
          counted={counted}
          pixel={pixel}
          missing={missing}
          testId={testId}
        />
      )
    );
  const mark = profile !== undefined && (
    <span className="pointer-events-auto relative z-[1] flex" onClick={head.onOpen}>
      <ProfileLetter name={profile.name} hue={profile.hue} testId={`mark-${testId}`} />
    </span>
  );
  const actions = <span className={`flex items-center gap-[2px] ${hoverAction}`}>{menu}</span>;
  return (
    <>
      <div
        data-testid={testId}
        draggable={onSwap !== undefined}
        onDragStart={(event) => {
          event.dataTransfer.setData(projectDrag, local.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        className={`flex-none ${onSwap === undefined ? "" : "cursor-grab active:cursor-grabbing"} ${pinned ? "mb-[3px]" : ""}`}
      >
        {pinned ? (
          <Plate
            {...head}
            current={here === "main" && "true"}
            needs={pixel === "needs-you"}
            onKeyDown={(event) => {
              if (!foldable) return;
              if (event.key === "ArrowLeft") onFold(true);
              else if (event.key === "ArrowRight") onFold(false);
            }}
            tile={
              <CloudBadge shown={badge}>
                <ProjectTile projectId={local.id} size={28} testId={`look-${testId}`} />
              </CloudBadge>
            }
            name={title}
            end={
              <>
                <span
                  className={`${foldable ? actionRoomFolding : actionRoom} ${folded && foldable ? "min-w-[22px]" : ""}`}
                />
                {mark}
              </>
            }
            line={
              branch === null ? (
                inCloud ? (
                  "Cloud"
                ) : null
              ) : (
                <span className="flex min-w-0 items-center gap-[6px] text-dim">
                  <Icon name="branch" size={12} />
                  {branchName("min-w-0 text-fg2")}
                </span>
              )
            }
            lineEnd={
              readout && (
                <span className={foldable ? "touch:mr-[88px]" : "touch:mr-[44px]"}>{readout}</span>
              )
            }
            lineTestId={status["data-testid"]}
            lineState={status["data-state"]}
            actions={
              <span
                className={`absolute top-[5px] z-[1] flex items-center gap-[2px] ${profile === undefined ? "right-[5px]" : "right-[30px]"}`}
              >
                {actions}
                {foldable && (
                  <button
                    type="button"
                    data-testid={`fold-${testId}`}
                    aria-expanded={!folded}
                    aria-controls={listId}
                    aria-label={
                      folded ? `Show the workspaces of ${name}` : `Fold the workspaces of ${name}`
                    }
                    onClick={() => {
                      onFold(!folded);
                    }}
                    className={`flex size-5 flex-none items-center justify-center rounded-[4px] text-dim hover:text-fg ${rowRing} ${folded ? "" : caretReveal}`}
                  >
                    <Caret folded={folded} />
                  </button>
                )}
              </span>
            }
          />
        ) : (
          <QuietRow
            {...head}
            current={here === "main"}
            tile={
              <CloudBadge shown={badge}>
                <ProjectTile projectId={local.id} testId={`look-${testId}`} />
              </CloudBadge>
            }
            name={title}
            branch={hasReadout ? null : branchName("max-w-[45%] flex-none text-dim")}
            readout={hasReadout && readout}
            status={status}
            mark={mark}
            actions={actions}
          />
        )}
      </div>
      {copy !== undefined && onSwap !== undefined && (
        <TuckedCard
          name={name}
          testId={testId}
          copy={copy}
          cloudInFront={inCloud}
          branch={otherMain === undefined ? null : workspaceLabel(local, otherMain)}
          pixel={mostUrgentPixel(other?.workspaces.map(({ key }) => pixelFor(other.id, key)) ?? [])}
          count={otherTabs.length}
          onSwap={onSwap}
        />
      )}
      {(foldable || shown.length + merged.length > 0) && (
        <ul
          id={listId}
          hidden={shown.length + merged.length === 0}
          aria-label={name}
          className="flex flex-col gap-px"
        >
          {shown.map((each) => (
            <li key={each.workspace.key}>
              <WorkspaceRow {...each} />
            </li>
          ))}
          {merged.length > 0 && (
            <MergedRows
              rows={merged}
              testId={testId}
              name={name}
              opened={mergedOpen}
              onToggle={setMergedOpen}
            />
          )}
        </ul>
      )}
    </>
  );
}

function dropSpot(
  { pinned, rows }: ProjectGroup,
  index: number,
  dragged: string | undefined,
): DropSpot | undefined {
  const before = rows[index]?.project.id ?? null;
  const at = rows.findIndex(({ project }) => project.id === dragged);
  const stays = at !== -1 && (index === at || index === at + 1);
  return stays ? undefined : { pinned, before };
}

function isLowerHalf(event: DragEvent<HTMLElement>): boolean {
  const box = event.currentTarget.getBoundingClientRect();
  return event.clientY > box.top + box.height / 2;
}

export function Sidebar({
  projects,
  pinned,
  selected,
  onSelect,
  onShowAgents,
  onNewWorkspace,
  onAddCloudCopy,
  onCloudAct,
  onAboutRepo,
  onRemove,
  onArchive,
  onMove,
  onPin,
  focusProjectId,
  pixelFor,
  pullRequestFor,
  processesFor,
  workingSince,
  unopened,
  tabsFor,
  copyOf,
  alone,
  cloning,
  onClone,
  onCancelClone,
  held,
  onConnect,
  cloudInFront,
  onSwap,
  deck,
  limits,
  inboxCount,
  agentsShown,
  inboxShown,
  frame,
  frameRight,
  updateVersion,
}: SidebarProps) {
  const [dropAt, setDropAt] = useState<DropSpot>();
  const [dragging, setDragging] = useState(false);
  const dragged = useRef<string>(undefined);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const fold = (projectId: string, shut: boolean) => {
    setFolded((current) => {
      const next = new Set(current);
      if (shut) next.add(projectId);
      else next.delete(projectId);
      return next;
    });
  };
  const listed = projects ?? [];
  const rows = projectRows([...listed, ...[...alone.values()].map(cloudPlace)], pinned);
  const cloneOf = (copy: CloudCopyView | undefined): CloneAct | undefined =>
    copy && {
      state: cloning === null ? "free" : cloning.id === copy.id ? "here" : "elsewhere",
      orphan: cloning === null || alone.has(cloning.id) ? null : cloning.name,
      onStart: () => {
        onClone(copy);
      },
      onCancel: onCancelClone,
    };
  const aloneRows = rows.filter(({ project }) => alone.has(project.id));
  const groups: ProjectGroup[] = [
    { pinned: true, label: "Pinned", rows: rows.filter((row) => row.pinned) },
    {
      pinned: false,
      label: "Projects",
      rows: rows.filter((row) => !row.pinned && !aloneRows.includes(row)),
    },
  ];
  const dropHandlers = (
    group: ProjectGroup,
    indexAt: (event: DragEvent<HTMLElement>) => number,
  ) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!event.dataTransfer.types.includes(projectDrag)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDragging(true);
      setDropAt(dropSpot(group, indexAt(event), dragged.current));
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      const moved = event.dataTransfer.getData(projectDrag);
      if (moved === "") return;
      event.preventDefault();
      endDrag();
      const spot = dropSpot(group, indexAt(event), moved);
      const isListed = listed.some(({ id }) => id === moved);
      if (isListed && spot !== undefined) onMove(moved, spot.before, spot.pinned);
    },
  });
  const endDrag = () => {
    setDropAt(undefined);
    setDragging(false);
  };
  return (
    <>
      <TopRow
        frame={frame}
        left={0}
        right={frameRight}
        pad={[10, 8]}
        testId="sidebar-top"
        className="h-11"
      >
        <span className="flex-1" />
        {updateVersion !== null && <UpdateMark version={updateVersion} />}
        <span data-guide="workspace" className="flex">
          <CommandButton
            command="workspace.new"
            variant="ghost"
            size="small"
            icon="compose"
            label="New workspace"
            tooltip="New workspace"
            testId="sidebar-new-workspace"
          />
        </span>
        <CommandButton
          command="sidebar.toggle"
          variant="ghost"
          size="small"
          icon="sidebar"
          label="Hide the sidebar"
          tooltip="Hide the sidebar"
          expanded
          controls="sidebar"
          testId="sidebar-toggle"
        />
      </TopRow>
      <div className="flex flex-none flex-col px-2">
        {deck}
        <CommandRow
          command="palette.commands"
          icon="search"
          text="Search or run a command"
          testId="open-command-menu"
          className="mb-[14px] w-full bg-hover text-dim hover:not-data-disabled:text-fg2"
        />
      </div>
      <div
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2"
        onDragLeave={(event) => {
          const into = event.relatedTarget;
          if (!(into instanceof Node && event.currentTarget.contains(into))) setDropAt(undefined);
        }}
        onDragStart={(event) => {
          dragged.current = event.dataTransfer.getData(projectDrag);
        }}
        onDragEnd={endDrag}
      >
        {groups
          .filter((group) => !group.pinned || group.rows.length > 0 || dragging)
          .map((group) => {
            const shown = group.pinned ? group.rows : [...group.rows, ...aloneRows];
            const locals = group.rows.length;
            const landsAt = (before: string | null) =>
              dropAt?.pinned === group.pinned && dropAt.before === before
                ? "border-accent"
                : "border-transparent";
            return (
              <nav
                key={group.label}
                aria-label={group.label}
                className="flex flex-none flex-col not-first:mt-2"
              >
                <div
                  className="mt-[6px] flex h-[26px] flex-none items-center justify-between pl-2 text-[11.5px] font-semibold text-dim"
                  {...dropHandlers(group, () => 0)}
                >
                  {group.label}
                  {!group.pinned && (
                    <CommandButton
                      command="project.add"
                      variant="ghost"
                      size="small"
                      icon="plus"
                      label="Add a project"
                      tooltip="Add a project"
                      testId="add-project"
                    />
                  )}
                </div>
                {!group.pinned && projects?.length === 0 && alone.size === 0 && (
                  <p data-testid="no-projects" className="px-2 py-1 text-[13px] text-dim">
                    No projects yet
                  </p>
                )}
                {shown.map((row, index) => {
                  const { id } = row.project;
                  const copy = alone.get(id);
                  const either = copy ?? copyOf.get(id);
                  const clone = cloneOf(copy);
                  const inCloud = copy !== undefined || cloudInFront(id);
                  const name = visibleText(row.project.name);
                  const missing = !inCloud && row.project.missing !== null;
                  const move = (to: number) => () => {
                    onMove(id, group.rows[to]?.project.id ?? null, group.pinned);
                  };
                  return (
                    <div
                      key={id}
                      data-testid={`${row.testId}-group`}
                      className={`flex flex-col gap-px border-t-2 ${index > locals ? "border-transparent" : landsAt(copy === undefined ? id : null)}`}
                      {...dropHandlers(group, (event) =>
                        Math.min(locals, index + (isLowerHalf(event) ? 1 : 0)),
                      )}
                    >
                      <ProjectRows
                        row={row}
                        folded={folded.has(id)}
                        onFold={(shut) => {
                          fold(id, shut);
                        }}
                        selected={selected}
                        onSelect={onSelect}
                        onArchive={onArchive}
                        focus={id === focusProjectId}
                        pixelFor={pixelFor}
                        pullRequestFor={pullRequestFor}
                        processesFor={processesFor}
                        workingSince={workingSince}
                        unopened={unopened}
                        tabsFor={tabsFor}
                        copy={either}
                        cloning={clone?.state === "here"}
                        inCloud={inCloud}
                        badge={inCloud}
                        onSwap={
                          copy === undefined
                            ? () => {
                                onSwap(id, !cloudInFront(id));
                              }
                            : undefined
                        }
                        menu={
                          <>
                            {!missing && !inCloud && (
                              <Button
                                variant="ghost"
                                size="small"
                                icon="plus"
                                label={`New workspace in ${name}`}
                                tooltip={`New workspace in ${name}`}
                                testId={row.newWorkspaceTestId}
                                disabled={held}
                                onClick={() => {
                                  onNewWorkspace(id);
                                }}
                              />
                            )}
                            <ProjectMenu
                              name={name}
                              testId={row.testId}
                              missing={missing}
                              pinned={group.pinned}
                              held={held}
                              onPin={() => {
                                onPin(id, !group.pinned);
                              }}
                              onNewWorkspace={() => {
                                onNewWorkspace(id);
                              }}
                              onAddCloudCopy={
                                copy === undefined && onAddCloudCopy !== undefined
                                  ? () => {
                                      onAddCloudCopy(id);
                                    }
                                  : undefined
                              }
                              copy={either}
                              clone={clone}
                              onConnect={onConnect}
                              onCloudAct={(act) => {
                                if (either !== undefined) {
                                  onCloudAct(either, act, `menu-${row.testId}`);
                                }
                              }}
                              onShowAgents={() => {
                                onShowAgents(inCloud && either !== undefined ? either.id : id);
                              }}
                              onSettings={() => {
                                onAboutRepo(row.project);
                              }}
                              onMoveUp={index === 0 ? undefined : move(index - 1)}
                              onMoveDown={index >= locals - 1 ? undefined : move(index + 2)}
                              onRemove={() => {
                                onRemove(row.project);
                              }}
                            />
                          </>
                        }
                      />
                    </div>
                  );
                })}
                <div
                  aria-hidden="true"
                  className={`h-0 border-t-2 ${locals < shown.length ? "border-transparent" : landsAt(null)}`}
                />
              </nav>
            );
          })}
      </div>
      <div className="mx-2 mb-2 flex-none border-t border-line pt-[6px]">
        {limits}
        <div className="flex items-center gap-[2px]">
          <CommandRow
            command="agents.show"
            icon="agents"
            text="Agents"
            testId="open-agents"
            hint={false}
            className={`flex-1 ${rowLook(agentsShown)} ${agentsShown ? "text-fg" : ""}`}
          />
          <InboxButton count={inboxCount} shown={inboxShown} />
          <CommandButton
            command="settings.show"
            variant="ghost"
            icon="settings"
            label="Open settings"
            tooltip="Open settings"
            testId="sidebar-settings"
          />
        </div>
      </div>
    </>
  );
}
