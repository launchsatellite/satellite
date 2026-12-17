import { useId, useState, type DragEvent, type ReactNode } from "react";
import type {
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
import { ProjectMenu } from "./project-menu.tsx";
import { readsReady, rowPixel, rowReadout } from "./row-readout.ts";
import { ageReadout, countLabel } from "../processes/process-words.ts";
import { counted, uncommittedLabel } from "./worktree-words.ts";
import { workspaceLabel } from "./use-projects.ts";
import { holderOf } from "./workspace-groups.ts";
import { placesOfWork, plateRows } from "./plate-rows.ts";
import { plateLine } from "../deck/deck-line.ts";
import { Plate } from "../ui/plate.tsx";
import type { SessionTab } from "../sessions/use-sessions.ts";

interface SidebarProps {
  projects: readonly ProjectView[] | undefined;
  selected: WorkspaceRef | null;
  onSelect: (ref: WorkspaceRef) => void;
  onShowAgents: (projectId: string) => void;
  onNewWorkspace: (projectId: string) => void;
  onAboutRepo: (project: ProjectView) => void;
  onRemove: (project: ProjectView) => void;
  onArchive: (project: ProjectView, workspace: WorkspaceView) => void;
  onMove: (projectId: string, before: string | null) => void;
  focusProjectId: string | undefined;
  pixelFor: (projectId: string, workspace: WorkspaceKey) => PixelState;
  pullRequestFor: (ref: WorkspaceRef) => PullRequestFound | null;
  processesFor: (ref: WorkspaceRef) => number;
  workingSince: (ref: WorkspaceRef) => number | undefined;
  unopened: (ref: WorkspaceRef) => boolean;
  tabsFor: (ref: WorkspaceRef) => readonly SessionTab[];
  deck: ReactNode;
  inboxCount: number;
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
}
interface ProjectRow {
  project: ProjectView;
  testId: string;
  newWorkspaceTestId: string;
  workspaceTestIds: string[];
  showParent: boolean;
}

const projectDrag = "application/x-satellite-project";
const hoverAction =
  "opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 group-has-[[data-popup-open]]:opacity-100";
const caretReveal = "opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100";
const hoverHide =
  "group-hover:invisible group-has-[:focus-visible]:invisible group-has-[[data-popup-open]]:invisible";
const noSessionLine = "No session yet";
const actionRoom =
  "group-hover:min-w-[52px] group-has-[:focus-visible]:min-w-[52px] group-has-[[data-popup-open]]:min-w-[52px]";
const actionRoomFolding =
  "group-hover:min-w-[74px] group-has-[:focus-visible]:min-w-[74px] group-has-[[data-popup-open]]:min-w-[74px]";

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
      className={`ml-auto flex flex-none items-center pl-2 font-pixel text-[11px] text-dim uppercase ${givesWay ? "group-hover:invisible group-has-[:focus-visible]:invisible" : ""}`}
    >
      {shown}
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

function projectRows(projects: readonly ProjectView[]): ProjectRow[] {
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
      className={`group relative flex h-7 items-center gap-[6px] pr-2 whitespace-nowrap pl-[18px] text-[13px] ${archivable ? "hover:pr-8 has-[:focus-visible]:pr-8" : ""} ${current ? "text-fg" : tone} ${rowLook(current)}`}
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
        className={`flex h-[26px] w-full items-center gap-[6px] pl-[21px] text-left text-[12px] text-dim hover:text-fg2 ${rowLook(false)} ${rowRing}`}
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

function InboxButton({ count, shown }: { count: number; shown: boolean }) {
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
          className="pointer-events-none absolute -top-px -right-[3px] h-[15px] min-w-[15px] rounded-full bg-signal px-1 text-center font-pixel text-[10px] leading-[15px] text-pri-fg ring-2 ring-side"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </span>
  );
}

function ProjectRows({
  row: { project, testId, newWorkspaceTestId, workspaceTestIds, showParent },
  folded,
  onFold,
  selected,
  onSelect,
  onNewWorkspace,
  onShowAgents,
  onAboutRepo,
  onRemove,
  onMoveUp,
  onMoveDown,
  onArchive,
  focus,
  pixelFor,
  pullRequestFor,
  processesFor,
  workingSince,
  unopened,
  tabsFor,
}: {
  row: ProjectRow;
  folded: boolean;
  onFold: (folded: boolean) => void;
  selected: WorkspaceRef | null;
  onSelect: (ref: WorkspaceRef) => void;
  onNewWorkspace: (projectId: string) => void;
  onShowAgents: (projectId: string) => void;
  onAboutRepo: SidebarProps["onAboutRepo"];
  onRemove: SidebarProps["onRemove"];
  onMoveUp: (() => void) | undefined;
  onMoveDown: (() => void) | undefined;
  onArchive: SidebarProps["onArchive"];
  focus: boolean;
  pixelFor: SidebarProps["pixelFor"];
  pullRequestFor: SidebarProps["pullRequestFor"];
  processesFor: SidebarProps["processesFor"];
  workingSince: SidebarProps["workingSince"];
  unopened: SidebarProps["unopened"];
  tabsFor: SidebarProps["tabsFor"];
}) {
  const name = visibleText(project.name);
  const listId = useId();
  const [mergedOpen, setMergedOpen] = useState(false);
  const missing = project.missing !== null;
  const profile = useProfiles().profileOf(project.id);
  const here = selected?.projectId === project.id ? selected.workspace : undefined;
  const rowFor = (each: WorkspaceView): RowProps => {
    const ref = { projectId: project.id, workspace: each.key };
    const holder = holderOf(project.workspaces, each);
    return {
      holder: holder === undefined ? undefined : workspaceLabel(project, holder),
      project,
      workspace: each,
      testId: workspaceTestIds[project.workspaces.indexOf(each)],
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
    };
  };
  const all = project.workspaces.map(rowFor);
  const main = all.find(({ workspace }) => workspace.key === "main");
  const { rows, merged } = plateRows(
    all,
    ({ pullRequest, pixel }) => pullRequest?.state === "merged" && pixel === "idle",
  );
  const shown = folded ? [...rows, ...merged].filter(({ current }) => current) : rows;
  const hidden = rows.length + merged.length - shown.length;
  const foldable = rows.length + merged.length > 0;
  const mainRef = { projectId: project.id, workspace: "main" as const };
  const tabs = tabsFor(mainRef);
  const line = plateLine(tabs, noSessionLine);
  const mainPixel = main === undefined ? "idle" : rowPixel(main.pullRequest, main.pixel);
  const pixel = mostUrgentPixel(all.map((each) => rowPixel(each.pullRequest, each.pixel)));
  const count = placesOfWork(tabs.length, project.workspaces.length);
  const branch = main === undefined ? null : workspaceLabel(project, main.workspace);
  const state = pixel === "idle" ? undefined : pixelLabel(pixel);
  const worktrees = (count: number) =>
    count === 1 ? "1 workspace" : `${String(count)} workspaces`;
  const label = [
    project.name,
    showParent ? project.parent : undefined,
    profile === undefined ? undefined : `${profile.name} profile`,
    missing ? "missing" : state,
    line.text,
    branch === null ? undefined : `on ${branch}`,
    ...(main === undefined
      ? []
      : readoutParts(main.workspace, main.pullRequest, main.pixel, main.processes)),
    folded && hidden > 0 ? `${worktrees(hidden)} folded` : undefined,
  ]
    .filter((part) => part !== undefined)
    .map(visibleText)
    .join(", ");
  const fold = (shut: boolean) => {
    if (foldable && shut !== folded) onFold(shut);
  };
  return (
    <>
      <div
        data-testid={testId}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(projectDrag, project.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        className="mb-[3px] flex-none cursor-grab active:cursor-grabbing"
      >
        <Plate
          testId={main?.testId}
          label={label}
          current={here === "main" && "true"}
          needs={line.needs}
          focus={focus}
          onOpen={() => {
            onSelect(mainRef);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") fold(true);
            else if (event.key === "ArrowRight") fold(false);
          }}
          tile={<ProjectTile projectId={project.id} size={28} testId={`look-${testId}`} />}
          name={
            <>
              <VisibleName text={project.name} />
              {showParent && (
                <span className="ml-2 font-medium text-dim">
                  <VisibleName text={project.parent} />
                </span>
              )}
            </>
          }
          end={
            <span
              className={`flex items-center justify-end gap-[6px] font-pixel text-[11px] text-dim uppercase ${hoverHide} ${foldable ? actionRoomFolding : actionRoom} ${folded && foldable ? "pr-[22px]" : ""}`}
            >
              {missing ? (
                <span>Missing</span>
              ) : (
                <>
                  {(count > 0 || pixel !== "idle") && (
                    <StatusPixel state={pixel} size={6} testId={`${testId}-pixel`} />
                  )}
                  {count > 0 && <span data-testid={`${testId}-count`}>{count}</span>}
                </>
              )}
            </span>
          }
          line={<VisibleName text={line.text} />}
          lineEnd={
            <>
              {main !== undefined && (
                <Readout
                  workspace={main.workspace}
                  pullRequest={main.pullRequest}
                  pixel={main.pixel}
                  processes={main.processes}
                  workingSince={main.workingSince}
                  testId={main.testId}
                  givesWay={false}
                />
              )}
              {main !== undefined && (
                <span
                  data-testid={main.testId === undefined ? undefined : `${main.testId}-branch`}
                  dir="ltr"
                  className="min-w-0 truncate font-mono text-[11px] [unicode-bidi:isolate]"
                >
                  <VisibleName text={workspaceLabel(project, main.workspace)} />
                </span>
              )}
              {profile !== undefined && (
                <span
                  className="pointer-events-auto relative z-[1] flex"
                  onClick={() => {
                    onSelect(mainRef);
                  }}
                >
                  <ProfileLetter name={profile.name} hue={profile.hue} testId={`mark-${testId}`} />
                </span>
              )}
            </>
          }
          lineTestId={main?.testId === undefined ? undefined : `${main.testId}-status`}
          lineState={mainPixel}
          actions={
            <span className="absolute top-[5px] right-[5px] z-[1] flex items-center gap-[2px]">
              <span className={`flex items-center gap-[2px] ${hoverAction}`}>
                {!missing && (
                  <Button
                    variant="ghost"
                    size="small"
                    icon="plus"
                    label={`New workspace in ${name}`}
                    tooltip={`New workspace in ${name}`}
                    testId={newWorkspaceTestId}
                    onClick={() => {
                      onNewWorkspace(project.id);
                    }}
                  />
                )}
                <ProjectMenu
                  name={name}
                  testId={testId}
                  missing={missing}
                  onNewWorkspace={() => {
                    onNewWorkspace(project.id);
                  }}
                  onShowAgents={() => {
                    onShowAgents(project.id);
                  }}
                  onSettings={() => {
                    onAboutRepo(project);
                  }}
                  onMoveUp={onMoveUp}
                  onMoveDown={onMoveDown}
                  onRemove={() => {
                    onRemove(project);
                  }}
                />
              </span>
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
      </div>
      {foldable && (
        <ul
          id={listId}
          hidden={shown.length === 0 && (folded || merged.length === 0)}
          aria-label={name}
          className="flex flex-col gap-px"
        >
          {shown.map((each) => (
            <li key={each.workspace.key}>
              <WorkspaceRow {...each} />
            </li>
          ))}
          {!folded && merged.length > 0 && (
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

function dropBefore(
  event: DragEvent<HTMLElement>,
  projects: readonly ProjectView[],
  index: number,
  dragged: string | undefined,
): string | null | undefined {
  const box = event.currentTarget.getBoundingClientRect();
  const after = event.clientY > box.top + box.height / 2;
  const before = (after ? projects[index + 1] : projects[index])?.id ?? null;
  const at = projects.findIndex((project) => project.id === dragged);
  const stays = before === dragged || before === (projects[at + 1]?.id ?? null);
  return at === -1 || stays ? undefined : before;
}

export function Sidebar({
  projects,
  selected,
  onSelect,
  onShowAgents,
  onNewWorkspace,
  onAboutRepo,
  onRemove,
  onArchive,
  onMove,
  focusProjectId,
  pixelFor,
  pullRequestFor,
  processesFor,
  workingSince,
  unopened,
  tabsFor,
  deck,
  inboxCount,
  inboxShown,
  frame,
  frameRight,
  updateVersion,
}: SidebarProps) {
  const [dropAt, setDropAt] = useState<string | null>();
  const [dragged, setDragged] = useState<string>();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const fold = (projectId: string, shut: boolean) => {
    setFolded((current) => {
      const next = new Set(current);
      if (shut) next.add(projectId);
      else next.delete(projectId);
      return next;
    });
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
          className="mb-[14px] w-full bg-hover text-dim hover:text-fg2"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2 pb-2">
        <div className="mt-[6px] flex h-[26px] flex-none items-center justify-between pl-2 text-[11.5px] font-semibold text-dim">
          Projects
          <CommandButton
            command="project.add"
            variant="ghost"
            size="small"
            icon="plus"
            label="Add a project"
            tooltip="Add a project"
            testId="add-project"
          />
        </div>
        {projects?.length === 0 && (
          <p data-testid="no-projects" className="px-2 py-1 text-[13px] text-dim">
            No projects yet
          </p>
        )}
        {projects !== undefined && projects.length > 0 && (
          <nav
            aria-label="Projects"
            className="flex flex-col"
            onDragLeave={(event) => {
              const into = event.relatedTarget;
              if (!(into instanceof Node && event.currentTarget.contains(into)))
                setDropAt(undefined);
            }}
            onDragStart={(event) => {
              setDragged(event.dataTransfer.getData(projectDrag));
            }}
            onDragEnd={() => {
              setDropAt(undefined);
              setDragged(undefined);
            }}
          >
            {projectRows(projects).map((row, index) => (
              <div
                key={row.project.id}
                data-testid={`${row.testId}-group`}
                className={`flex flex-col gap-px border-t-2 ${dropAt === row.project.id ? "border-accent" : "border-transparent"}`}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(projectDrag)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setDropAt(dropBefore(event, projects, index, dragged));
                }}
                onDrop={(event) => {
                  const moved = event.dataTransfer.getData(projectDrag);
                  if (moved === "") return;
                  event.preventDefault();
                  setDropAt(undefined);
                  const before = dropBefore(event, projects, index, moved);
                  if (before !== undefined) onMove(moved, before);
                }}
              >
                <ProjectRows
                  row={row}
                  folded={folded.has(row.project.id)}
                  onFold={(shut) => {
                    fold(row.project.id, shut);
                  }}
                  selected={selected}
                  onSelect={onSelect}
                  onNewWorkspace={onNewWorkspace}
                  onShowAgents={onShowAgents}
                  onAboutRepo={onAboutRepo}
                  onRemove={onRemove}
                  onMoveUp={
                    index === 0
                      ? undefined
                      : () => {
                          onMove(row.project.id, projects[index - 1]?.id ?? null);
                        }
                  }
                  onMoveDown={
                    index === projects.length - 1
                      ? undefined
                      : () => {
                          onMove(row.project.id, projects[index + 2]?.id ?? null);
                        }
                  }
                  onArchive={onArchive}
                  focus={row.project.id === focusProjectId}
                  pixelFor={pixelFor}
                  pullRequestFor={pullRequestFor}
                  processesFor={processesFor}
                  workingSince={workingSince}
                  unopened={unopened}
                  tabsFor={tabsFor}
                />
              </div>
            ))}
            <div
              aria-hidden="true"
              className={`h-0 border-t-2 ${dropAt === null ? "border-accent" : "border-transparent"}`}
            />
          </nav>
        )}
      </div>
      <div className="mx-2 mb-2 flex flex-none items-center gap-[2px] border-t border-line pt-[6px]">
        <CommandRow
          command="agents.show"
          icon="agents"
          text="Agents"
          testId="open-agents"
          hint={false}
          className={`flex-1 ${rowLook(false)}`}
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
    </>
  );
}
