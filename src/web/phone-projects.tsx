import { cloudPlace, aloneInOrder } from "../renderer/cloud/cloud-places.ts";
import { Row } from "../renderer/cloud/cloud-card.tsx";
import { isOpen, stateNames } from "../renderer/cloud/cloud-words.ts";
import { CopyReadout } from "../renderer/cloud/tucked-card.tsx";
import { CommandButton, useCommands } from "../renderer/commands/commands-context.tsx";
import { plateLine } from "../renderer/deck/deck-line.ts";
import { ageReadout } from "../renderer/processes/process-words.ts";
import { workspaceLabel } from "../renderer/projects/use-projects.ts";
import { mostUrgent, pixelLabel } from "../renderer/sessions/session-pixel.ts";
import type { Sessions } from "../renderer/sessions/use-sessions.ts";
import { plateNeedsEdge } from "../renderer/ui/plate.tsx";
import { ProjectTile } from "../renderer/ui/project-tile.tsx";
import { rowLook, rowRing } from "../renderer/ui/row-look.ts";
import { useSharedNow } from "../renderer/ui/shared-now.ts";
import { StatusPixel } from "../renderer/ui/status-pixel.tsx";
import { Twin } from "../renderer/ui/twin.tsx";
import { VisibleName } from "../renderer/ui/visible-name.tsx";
import { WorkspaceIcon } from "../renderer/ui/workspace-icon.tsx";
import type { CloudCopyView, WorkspaceRef } from "../shared/bridge-contract.ts";
import { repeatedNames, shownParent } from "../shared/project-names.ts";
import { visibleText } from "../shared/visible-text.ts";
import type { Followed } from "./copy-follower.ts";
import { PhoneBar, PhoneCommand } from "./phone-bar.tsx";
import { NoCopies } from "./web-states.tsx";

interface PlateProps {
  readonly copy: CloudCopyView;
  readonly repeated: ReadonlySet<string>;
  readonly sessions: Sessions;
  readonly onSelect: (ref: WorkspaceRef) => void;
}

function Plate({ copy, repeated, sessions, onSelect }: PlateProps) {
  const now = useSharedNow();
  const project = cloudPlace(copy);
  const parent = shownParent(project, repeated);
  const tabs = sessions.agents.filter(({ workspace }) => workspace.projectId === copy.id);
  const pixel = mostUrgent(tabs.map(({ status }) => status));
  const { text, needs } =
    tabs.length > 0 || copy.repository === null
      ? plateLine(tabs)
      : { text: isOpen(copy) ? "No session yet" : copy.repository, needs: false };
  const state = tabs.length === 0 ? undefined : pixelLabel(pixel);
  const dims = copy.state === "asleep";
  const worktrees = project.workspaces.filter(({ key }) => key !== "main");
  return (
    <li className="flex flex-col">
      <button
        type="button"
        data-testid="phone-project"
        aria-label={[project.name, parent, state, text, stateNames[copy.state]]
          .filter((part) => part !== undefined)
          .map(visibleText)
          .join(", ")}
        onClick={() => {
          onSelect({ projectId: copy.id, workspace: "main" });
        }}
        className={`grid min-h-[68px] w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-[2px] rounded-[12px] border bg-bg px-[14px] py-3 text-left active:bg-hover ${needs ? plateNeedsEdge : "border-line"} ${rowRing}`}
      >
        <span className="row-span-2 flex">
          <ProjectTile projectId={copy.id} size={28} />
        </span>
        <span
          className={`min-w-0 truncate text-[15px] leading-5 font-semibold ${dims ? "text-dim" : "text-fg"}`}
        >
          <VisibleName text={project.name} />
          {parent !== undefined && (
            <span className="ml-2 font-medium text-dim">
              <VisibleName text={parent} />
            </span>
          )}
        </span>
        <span className="flex items-center gap-[6px] justify-self-end font-pixel text-[11px] text-dim">
          {tabs.length > 0 && (
            <>
              <StatusPixel state={pixel} size={6} />
              {tabs.length}
            </>
          )}
        </span>
        <span className="col-span-2 flex min-w-0 items-center gap-3">
          <span
            className={`min-w-0 flex-1 truncate text-[13px] leading-5 ${needs ? "text-sigfg" : "text-dim"}`}
          >
            <VisibleName text={text} />
          </span>
          <CopyReadout copy={copy} />
        </span>
      </button>
      {worktrees.length > 0 && (
        <ul aria-label={visibleText(project.name)} className="flex flex-col pt-1">
          {worktrees.map((worktree) => {
            const ref = { projectId: copy.id, workspace: worktree.key };
            const shown = sessions.pixelFor(copy.id, worktree.key);
            const since = sessions.workingSince(ref);
            return (
              <li key={worktree.key}>
                <button
                  type="button"
                  data-testid="phone-worktree"
                  onClick={() => {
                    onSelect(ref);
                  }}
                  className={`flex h-11 w-full items-center gap-[10px] pr-[14px] pl-6 text-left text-[14px] text-fg2 ${rowLook(false)} ${rowRing}`}
                >
                  <WorkspaceIcon state={shown} label={pixelLabel(shown)} />
                  <span dir="ltr" className="min-w-0 flex-1 truncate [unicode-bidi:isolate]">
                    <VisibleName text={workspaceLabel(project, worktree)} />
                  </span>
                  {shown === "working" && since !== undefined && (
                    <span className="flex-none font-pixel text-[11px] text-dim">
                      {ageReadout(Math.max(0, now - since))}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

export function PhoneProjects({
  followed: { copies, unnamed },
  inboxCount,
  ...plate
}: {
  followed: Followed;
  inboxCount: number;
} & Omit<PlateProps, "copy" | "repeated">) {
  const commands = useCommands();
  const all = copies ?? [];
  const listed = [
    ...all.filter(({ repository }) => repository === null),
    ...aloneInOrder(all.filter(({ repository }) => repository !== null)),
  ];
  const repeated = repeatedNames(listed.map(cloudPlace));
  const waiting = inboxCount === 0 ? "nothing waiting" : `${String(inboxCount)} waiting`;
  return (
    <>
      <PhoneBar testId="phone-home">
        <span className="px-2">
          <Twin height={18} />
        </span>
        <span className="flex-1" />
        <PhoneCommand
          command="inbox.show"
          icon="inbox"
          label={`Inbox, ${waiting}`}
          testId="inbox-open"
        >
          {inboxCount > 0 && (
            <span
              data-testid="inbox-count"
              aria-hidden="true"
              className="absolute top-[5px] right-[3px] h-[15px] min-w-[15px] rounded-full bg-signal px-1 text-center font-pixel text-[10px] leading-[15px] text-on-signal ring-2 ring-win"
            >
              {inboxCount > 99 ? "99+" : inboxCount}
            </span>
          )}
        </PhoneCommand>
        <PhoneCommand
          command="settings.show"
          icon="settings"
          label="Open settings"
          testId="phone-settings"
        />
      </PhoneBar>
      {listed.length + unnamed.length === 0 && <NoCopies />}
      <div
        data-testid="phone-projects"
        hidden={listed.length + unnamed.length === 0}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto bg-win px-3 pt-1 pb-4"
      >
        <ul aria-label="Projects" className="flex flex-col gap-2">
          {listed.map((copy) => (
            <Plate key={copy.id} copy={copy} repeated={repeated} {...plate} />
          ))}
        </ul>
        {unnamed.map(({ id, state, size, quiet }) => (
          <div key={id} className="rounded-[12px] border border-line bg-bg">
            <Row
              testId="web-unnamed"
              pixel={state === "failed" ? "needs-you" : "idle"}
              name="A copy Satellite can't name"
              detail={`${stateNames[state]}. ${String(size)} vCPU, sleeps when quiet for ${quiet}.`}
            />
          </div>
        ))}
        {commands.get("project.add") !== undefined && (
          <div className="mt-auto flex justify-center pt-4">
            <CommandButton
              command="project.add"
              variant="secondary"
              size="large"
              icon="plus"
              testId="phone-add-project"
            >
              Add a project
            </CommandButton>
          </div>
        )}
      </div>
    </>
  );
}
