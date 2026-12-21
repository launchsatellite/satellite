import type { ReactNode } from "react";
import {
  copyActs,
  isDeleted,
  isOpen,
  stateNames,
  type CopyAct,
} from "../renderer/cloud/cloud-words.ts";
import { ageWords } from "../renderer/processes/process-words.ts";
import { workspaceLabel } from "../renderer/projects/use-projects.ts";
import { DialogShell } from "../renderer/ui/dialog.tsx";
import { Icon, type IconName } from "../renderer/ui/icon.tsx";
import { ProjectTile } from "../renderer/ui/project-tile.tsx";
import { rowLook, rowRing } from "../renderer/ui/row-look.ts";
import { useSharedNow } from "../renderer/ui/shared-now.ts";
import { VisibleName } from "../renderer/ui/visible-name.tsx";
import type {
  CloudAct,
  CloudCopyView,
  ProjectView,
  WorkspaceView,
} from "../shared/bridge-contract.ts";
import { PhoneBar, PhoneButton, PhoneCommand } from "./phone-bar.tsx";

const actIcons: Readonly<Record<CloudAct, IconName>> = {
  ...{ wake: "running", retry: "refresh", stop: "stop", restart: "refresh" },
  ...{ resize: "settings", remove: "trash" },
};

function SheetRow({
  icon,
  testId,
  note,
  danger = false,
  onClick,
  children,
}: {
  icon: IconName;
  testId: string;
  note?: string | undefined;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`flex h-12 w-full flex-none items-center gap-3 px-3 text-left text-[15px] ${danger ? "text-danger" : "text-fg"} ${rowLook(false)} ${rowRing}`}
    >
      <span className={`flex ${danger ? "" : "text-fg2"}`}>
        <Icon name={icon} size={20} />
      </span>
      {children}
      {note !== undefined && <span className="ml-auto text-[12.5px] text-dim">{note}</span>}
    </button>
  );
}

export function PhoneCopyBar({
  copy,
  project,
  workspace,
  railShown,
  onBack,
  onMore,
}: {
  copy: CloudCopyView;
  project: ProjectView;
  workspace: WorkspaceView;
  railShown: boolean;
  onBack: () => void;
  onMore: () => void;
}) {
  const isMain = workspace.key === "main";
  return (
    <PhoneBar testId="cloud-header">
      <PhoneButton icon="arrow-left" label="Back" testId="web-back" onClick={onBack} />
      <ProjectTile projectId={copy.id} size={18} />
      <h1 data-testid="workspace-title" className="flex min-w-0 flex-1 flex-col pl-1 leading-5">
        <span className="truncate text-[16px] font-semibold">
          <VisibleName text={isMain ? project.name : workspaceLabel(project, workspace)} />
        </span>
        {!isMain && (
          <span className="truncate text-[12px] leading-4 text-dim">
            <VisibleName text={project.name} />
          </span>
        )}
      </h1>
      {isOpen(copy) && (
        <PhoneCommand
          command="rail.toggle"
          icon="rail"
          label="Show the rail"
          testId="rail-show"
          expanded={railShown}
        />
      )}
      {(isOpen(copy) || copyActs(copy).length > 0) && (
        <PhoneButton icon="more" label="More" testId="phone-more" onClick={onMore} />
      )}
    </PhoneBar>
  );
}

export function PhoneCopySheet({
  copy,
  name,
  onNewSession,
  onSettings,
  onAct,
  onClose,
}: {
  copy: CloudCopyView;
  name: string;
  onNewSession: (() => void) | undefined;
  onSettings: () => void;
  onAct: (act: CopyAct) => void;
  onClose: () => void;
}) {
  const now = useSharedNow();
  const state =
    copy.state === "on" && copy.since > 0
      ? `On for ${ageWords(Math.max(0, now - copy.since))}`
      : isDeleted(copy)
        ? "Deleted"
        : stateNames[copy.state];
  const acts = copyActs(copy);
  const removal = acts.find(({ act }) => act === "remove");
  const notes: Partial<Record<CloudAct, string>> = {
    stop: "Keeps every file",
    resize: `${String(copy.size)} vCPU`,
  };
  return (
    <DialogShell
      testId="phone-sheet"
      labelledBy="phone-sheet-name"
      describedBy="phone-sheet-state"
      closable
      returnFocusTo="phone-more"
      onClose={onClose}
      className="top-auto bottom-0 left-0 flex max-h-[88%] w-full translate-x-0 flex-col overflow-y-auto rounded-b-none border-x-0 border-b-0 px-2 pt-2 pb-[calc(8px+env(safe-area-inset-bottom))]"
    >
      <div className="mx-1 mb-[6px] flex items-center gap-3 border-b border-line px-2 pt-2 pb-3">
        <ProjectTile projectId={copy.id} size={28} />
        <div className="min-w-0 flex-1">
          <h2 id="phone-sheet-name" className="truncate text-[15px] font-semibold">
            <VisibleName text={name} />
          </h2>
          <p id="phone-sheet-state" className="text-[12.5px] text-dim">
            {copy.state === "on" ? `${state}, sleeps when quiet for ${copy.quiet}` : state}
          </p>
        </div>
      </div>
      {onNewSession !== undefined && (
        <SheetRow icon="plus" testId="phone-new-session" onClick={onNewSession}>
          New session
        </SheetRow>
      )}
      {acts.map((one) =>
        one.act === "remove" ? null : (
          <SheetRow
            key={one.act}
            icon={actIcons[one.act]}
            testId={`phone-${one.act}`}
            note={notes[one.act]}
            onClick={() => {
              onAct(one);
            }}
          >
            {one.name}
          </SheetRow>
        ),
      )}
      <SheetRow icon="settings" testId="phone-quiet" note={copy.quiet} onClick={onSettings}>
        Sleep when quiet
      </SheetRow>
      {removal !== undefined && (
        <div className="mt-[6px] flex flex-col border-t border-line pt-[6px]">
          <SheetRow
            icon="trash"
            testId="phone-remove"
            danger
            onClick={() => {
              onAct(removal);
            }}
          >
            Remove from the cloud…
          </SheetRow>
        </div>
      )}
    </DialogShell>
  );
}
