import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ProjectView, PullRequestFound, WorkspaceView } from "../../shared/bridge-contract.ts";
import { LineCounts, lineWords, type LineTotals } from "../changes/line-counts.tsx";
import { AboutButton } from "./about-button.tsx";
import { CommandButton } from "../commands/commands-context.tsx";
import { countLabel } from "../processes/process-words.ts";
import {
  checksState,
  readoutLabel,
  readoutPixel,
  readoutRest,
} from "../pull-request/pull-request-words.ts";
import { Button } from "../ui/button.tsx";
import { chipLook } from "../ui/chip.ts";
import { Icon } from "../ui/icon.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";
import { ProjectTile } from "../ui/project-tile.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";
import { nextStepLabels, type NextStepKind } from "./next-step.ts";
import { WorkspaceMenu } from "./workspace-menu.tsx";
import { remoteWords } from "./worktree-words.ts";

interface WorkspaceHeaderProps {
  project: ProjectView;
  workspace: WorkspaceView;
  base: string | null;
  ahead: number | null;
  behind: number | null;
  lines: LineTotals | null;
  linesBase: string | null;
  pullRequest: PullRequestFound | null;
  processes: number;
  step: NextStepKind | null;
  onShowChanges: () => void;
  onShowProcesses: () => void;
  onShowPullRequest: () => void;
  onStep: (step: NextStepKind) => void;
  onCopyBranch: () => void;
  railHidden: boolean;
  frame: Frame;
  edges: { left: number; right: number };
  lead: ReactNode;
}

const readoutButton = "min-w-0 flex-none px-[7px] font-normal";

function NextStep({ step, onStep }: { step: NextStepKind; onStep: (step: NextStepKind) => void }) {
  useLayoutEffect(
    () => () => {
      if (document.activeElement?.closest("[data-testid='next-step']") == null) return;
      document.querySelector<HTMLElement>("[data-testid='workspace-menu']")?.focus();
    },
    [],
  );
  return (
    <Button
      variant={step === "merge" ? "primary" : "secondary"}
      size="small"
      testId="next-step"
      data-step={step}
      onClick={() => {
        onStep(step);
      }}
    >
      {nextStepLabels[step]}
    </Button>
  );
}

export function WorkspaceHeader({
  project,
  workspace,
  base,
  ahead,
  behind,
  lines,
  linesBase,
  pullRequest,
  processes,
  step,
  onShowChanges,
  onShowProcesses,
  onShowPullRequest,
  onStep,
  onCopyBranch,
  railHidden,
  frame,
  edges,
  lead,
}: WorkspaceHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuHadFocus = useRef(false);
  const onMenuGone = useCallback((focused: boolean) => {
    setMenuOpen(false);
    menuHadFocus.current = focused;
  }, []);
  useLayoutEffect(() => {
    if (!menuHadFocus.current) return;
    menuHadFocus.current = false;
    document.querySelector<HTMLElement>("[data-testid='about-repo']")?.focus();
  });
  const here = project.missing === null;
  const name = workspace.name ?? "main";
  const { branch } = workspace;
  return (
    <TopRow
      as="header"
      frame={here && menuOpen ? { ...frame, covered: true } : frame}
      left={edges.left}
      right={edges.right}
      pad={[16, 10]}
      testId="workspace-header"
      focusable
      className="@container h-12 min-w-0 gap-[10px] border-b border-line whitespace-nowrap focus:outline-none"
    >
      {lead}
      <div className="flex min-w-[8ch] shrink items-center gap-[10px]">
        <h1
          data-testid="workspace-title"
          dir="ltr"
          className="flex min-w-0 items-center text-[14px] font-semibold whitespace-pre [unicode-bidi:isolate]"
        >
          <span className="mr-2 flex flex-none">
            <ProjectTile projectId={project.id} size={14} testId="workspace-title-tile" />
          </span>
          <span className="min-w-[2ch] shrink-[1000] truncate font-normal text-dim">
            <VisibleName text={project.name} />
          </span>
          <span className="flex-none font-normal text-dim"> / </span>
          <span className="min-w-0 truncate">
            <VisibleName text={name} />
          </span>
        </h1>
        {here && branch !== null && branch !== name && (
          <span className="hidden h-6 min-w-0 flex-[1_1_0] flex-wrap overflow-hidden @3xl:flex">
            <span className="h-6 w-0" />
            <span
              data-testid="workspace-branch"
              className="flex h-6 max-w-max min-w-0 flex-[1_1_12ch] items-center gap-[6px] font-mono text-[12px] text-dim"
            >
              <span className="flex-none">
                <Icon name="branch" size={13} />
              </span>
              <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
                <VisibleName text={branch} />
              </span>
            </span>
          </span>
        )}
      </div>
      <span className="flex flex-none items-center gap-1">
        {here && lines !== null && (
          <span className="hidden @min-[736px]:flex">
            <Button
              variant="ghost"
              size="small"
              testId="header-changes"
              label={lineWords(lines, linesBase)}
              tooltip={lineWords(lines, linesBase)}
              onClick={onShowChanges}
              className={readoutButton}
            >
              <LineCounts lines={lines} />
            </Button>
          </span>
        )}
        {here && pullRequest !== null && (
          <Button
            variant="ghost"
            size="small"
            testId="header-pull-request"
            data-number={pullRequest.number}
            data-checks={checksState(pullRequest.counts)}
            label={readoutLabel(pullRequest)}
            tooltip={readoutLabel(pullRequest)}
            onClick={onShowPullRequest}
            className={`${chipLook(readoutPixel(pullRequest))} font-normal hover:bg-hover`}
          >
            <StatusPixel state={readoutPixel(pullRequest)} size={6} />
            <span aria-hidden="true" className="font-pixel uppercase">
              #{pullRequest.number}
              <span className="hidden @2xl:inline">{readoutRest(pullRequest)}</span>
            </span>
          </Button>
        )}
        {here && processes > 0 && (
          <Button
            variant="ghost"
            size="small"
            testId="header-processes"
            data-count={processes}
            label={countLabel(processes)}
            tooltip={countLabel(processes)}
            onClick={onShowProcesses}
            className={`${readoutButton} gap-[5px] font-pixel text-dim`}
          >
            <Icon name="running" size={13} />
            <span aria-hidden="true">{processes}</span>
          </Button>
        )}
      </span>
      <span className="flex-1" />
      <span className="flex flex-none items-center gap-1">
        {step !== null && <NextStep step={step} onStep={onStep} />}
        <AboutButton />
        {here && (
          <WorkspaceMenu
            base={base}
            remote={remoteWords(ahead, behind)}
            copyable={branch !== null || workspace.unread === true}
            archivable={workspace.key !== "main" && !workspace.outside}
            onCopyBranch={onCopyBranch}
            onOpenChange={setMenuOpen}
            onGone={onMenuGone}
          />
        )}
        {railHidden && (
          <CommandButton
            command="rail.toggle"
            variant="ghost"
            size="small"
            icon="rail"
            label="Show the rail"
            tooltip="Show the rail"
            testId="rail-show"
          />
        )}
      </span>
    </TopRow>
  );
}
