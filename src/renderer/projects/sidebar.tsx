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
import { workspaceGroups } from "./workspace-groups.ts";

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
  hasSession: (ref: WorkspaceRef) => boolean;
  deck: ReactNode;
  inbox: ReactNode;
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

function FoldedReadout({ pixel, sessions }: { pixel: PixelState; sessions: number }) {
  if (sessions === 0 && pixel === "idle") return null;
  const label =
    sessions === 1 ? "1 workspace has a session" : `${String(sessions)} workspaces have a session`;
  return (
    <Tooltip text={sessions === 0 ? undefined : label}>
      <span className="flex items-center gap-[6px] font-pixel text-[11px] font-normal text-dim">
        <StatusPixel state={pixel} size={6} label={pixelLabel(pixel)} />
        {sessions > 0 && (
          <>
            <span aria-hidden="true">{sessions}</span>
            <span className="sr-only">{label}</span>
          </>
        )}
      </span>
    </Tooltip>
  );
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
  caret,
  hiddenRows,
  foldedNote,
}: RowProps & {
  holder?: string;
  caret?: ReactNode;
  hiddenRows?: ReactNode;
  foldedNote?: string | undefined;
}) {
  const nested = holder !== undefined;
  const archivable = workspace.key !== "main" && !workspace.outside && project.missing === null;
  const shown = rowPixel(pullRequest, pixel);
  const summary = [
    ...(nested ? [`Inside ${visibleText(holder)}`] : []),
    ...readoutParts(workspace, pullRequest, pixel, processes),
    ...(foldedNote === undefined ? [] : [foldedNote]),
  ].join(", ");
  const tone = workspace.key === "main" ? "text-dim" : "text-fg2";
  return (
    <div
      className={`group relative flex h-7 items-center gap-[6px] pr-2 whitespace-nowrap ${nested ? "pl-[53px] text-[12.5px]" : "pl-[33px] text-[13px]"} ${archivable ? "hover:pr-8 has-[:focus-visible]:pr-8" : ""} ${current ? "text-fg" : tone} ${rowLook(current)}`}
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
      {caret}
      {hiddenRows}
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

function GroupRows({
  workspace,
  nested,
  selected,
  rowFor,
}: {
  workspace: WorkspaceView;
  nested: readonly WorkspaceView[];
  selected: WorkspaceKey | undefined;
  rowFor: (workspace: WorkspaceView) => RowProps;
}) {
  const listId = useId();
  const [folded, setFolded] = useState(false);
  const row = rowFor(workspace);
  const label = workspaceLabel(row.project, workspace);
  const name = visibleText(label);
  const rows = nested.map(rowFor);
  const shown = folded ? rows.filter((each) => each.workspace.key === selected) : rows;
  const hidden = folded ? rows.filter((each) => each.workspace.key !== selected) : [];
  if (rows.length === 0) {
    return (
      <li>
        <WorkspaceRow {...row} />
      </li>
    );
  }
  const pixel = mostUrgentPixel(hidden.map((each) => rowPixel(each.pullRequest, each.pixel)));
  const worktrees = (count: number) => (count === 1 ? "1 worktree" : `${String(count)} worktrees`);
  const urgent = pixelLabel(pixel);
  return (
    <li>
      <WorkspaceRow
        {...row}
        caret={
          <button
            type="button"
            data-testid={row.testId === undefined ? undefined : `fold-${row.testId}`}
            aria-label={
              folded
                ? `Show the ${worktrees(hidden.length)} folded inside ${name}`
                : `Fold the ${worktrees(rows.length)} inside ${name}`
            }
            aria-expanded={!folded}
            aria-controls={listId}
            onClick={() => {
              setFolded(!folded);
            }}
            className={`relative -mx-[3px] flex size-[18px] flex-none items-center justify-center rounded-[4px] text-dim hover:text-fg ${rowRing} ${folded ? "" : caretReveal}`}
          >
            <Caret folded={folded} />
          </button>
        }
        foldedNote={
          hidden.length === 0
            ? undefined
            : [urgent, `${worktrees(hidden.length)} folded`]
                .filter((part) => part !== undefined)
                .join(", ")
        }
        hiddenRows={
          hidden.length > 0 && (
            <span
              data-testid={row.testId === undefined ? undefined : `${row.testId}-folded`}
              data-state={pixel}
              aria-hidden="true"
              className="flex flex-none items-center gap-[5px] font-pixel text-[11px] text-dim"
            >
              {pixel !== "idle" && <StatusPixel state={pixel} size={6} />}+{hidden.length}
            </span>
          )
        }
      />
      <ul
        id={listId}
        hidden={shown.length === 0}
        aria-label={`Inside ${name}`}
        className="mt-px flex flex-col gap-px"
      >
        {shown.map((each) => (
          <li key={each.workspace.key}>
            <WorkspaceRow {...each} holder={label} />
          </li>
        ))}
      </ul>
    </li>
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
  hasSession,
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
  hasSession: SidebarProps["hasSession"];
}) {
  const name = visibleText(project.name);
  const listId = useId();
  const refs = project.workspaces.map((workspace) => ({
    projectId: project.id,
    workspace: workspace.key,
  }));
  const missing = project.missing !== null;
  const profile = useProfiles().profileOf(project.id);
  return (
    <>
      <div
        data-testid={testId}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(projectDrag, project.id);
          event.dataTransfer.effectAllowed = "move";
        }}
        className="group relative flex-none cursor-grab text-[13px] font-semibold whitespace-nowrap text-fg active:cursor-grabbing"
      >
        <button
          type="button"
          data-testid={`fold-${testId}`}
          aria-expanded={!folded}
          aria-controls={listId}
          onClick={() => {
            onFold(!folded);
          }}
          className={`flex h-7 w-full items-center gap-2 pr-2 pl-2 text-left ${missing ? "group-hover:pr-8 group-has-[:focus-visible]:pr-8 group-has-[[data-popup-open]]:pr-8" : "group-hover:pr-14 group-has-[:focus-visible]:pr-14 group-has-[[data-popup-open]]:pr-14"} ${rowLook(false)} ${rowRing}`}
        >
          <ProjectTile projectId={project.id} testId={`look-${testId}`} />
          <span className="min-w-0 truncate">
            <VisibleName text={project.name} />
          </span>
          {showParent && (
            <span className="min-w-0 flex-[1_1_0%] truncate font-medium text-dim">
              <VisibleName text={project.parent} />
            </span>
          )}
          <span className={`-ml-[2px] flex flex-none text-dim ${folded ? "" : caretReveal}`}>
            <Caret folded={folded} />
          </span>
          {(missing || folded || profile !== undefined) && (
            <span className="ml-auto flex flex-none items-center gap-2 font-normal">
              {missing ? (
                <span className="font-pixel text-[11px] text-dim uppercase">Missing</span>
              ) : (
                folded && (
                  <span className="flex group-hover:hidden group-has-[:focus-visible]:hidden group-has-[[data-popup-open]]:hidden">
                    <FoldedReadout
                      pixel={mostUrgentPixel(
                        refs.map((ref) =>
                          rowPixel(pullRequestFor(ref), pixelFor(ref.projectId, ref.workspace)),
                        ),
                      )}
                      sessions={refs.filter(hasSession).length}
                    />
                  </span>
                )
              )}
              {profile !== undefined && (
                <ProfileLetter name={profile.name} hue={profile.hue} testId={`mark-${testId}`} />
              )}
            </span>
          )}
        </button>
        <span
          className={`absolute inset-y-0 right-[2px] flex items-center gap-[2px] ${hoverAction}`}
        >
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
      </div>
      <ul id={listId} hidden={folded} aria-label={name} className="flex flex-col gap-px">
        {workspaceGroups(project.workspaces).map(({ workspace, nested }) => (
          <GroupRows
            key={workspace.key}
            workspace={workspace}
            nested={nested}
            selected={selected?.projectId === project.id ? selected.workspace : undefined}
            rowFor={(each) => {
              const ref = { projectId: project.id, workspace: each.key };
              return {
                project,
                workspace: each,
                testId: workspaceTestIds[project.workspaces.indexOf(each)],
                current: selected?.projectId === project.id && selected.workspace === each.key,
                focus: focus && each.key === "main",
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
            }}
          />
        ))}
      </ul>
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
  hasSession,
  deck,
  inbox,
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
        {inbox}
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
                  hasSession={hasSession}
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
          className={`flex-1 ${rowLook(false)}`}
        />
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
