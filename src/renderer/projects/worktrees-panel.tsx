import type {
  ProjectView,
  PullRequestFound,
  WorkspaceRef,
  WorkspaceView,
} from "../../shared/bridge-contract.ts";
import { readoutLabel, readoutShort } from "../pull-request/pull-request-words.ts";
import { pixelLabel } from "../sessions/session-pixel.ts";
import { rowLook, rowRing } from "../ui/row-look.ts";
import { StatusPixel, type PixelState } from "../ui/status-pixel.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { workspaceLabel } from "./use-projects.ts";
import { worktreeWords } from "./worktree-words.ts";

interface WorktreesPanelProps {
  project: ProjectView;
  worktrees: readonly WorkspaceView[];
  pixelFor: (projectId: string, workspace: WorkspaceView["key"]) => PixelState;
  pullRequestFor: (ref: WorkspaceRef) => PullRequestFound | null;
  hasSession: (ref: WorkspaceRef) => boolean;
  onOpen: (ref: WorkspaceRef) => void;
}

export function WorktreesSummary({ needing }: { needing: number }) {
  if (needing === 0) return <>None need you</>;
  return (
    <>
      <StatusPixel state="needs-you" size={6} />
      {needing === 1 ? "1 needs you" : `${String(needing)} need you`}
    </>
  );
}

export function WorktreesPanel({
  project,
  worktrees,
  pixelFor,
  pullRequestFor,
  hasSession,
  onOpen,
}: WorktreesPanelProps) {
  return (
    <ul className="flex flex-col px-1">
      {worktrees.map((worktree, index) => {
        const ref = { projectId: project.id, workspace: worktree.key };
        const testId = `worktree-${String(index)}`;
        const pixel = pixelFor(project.id, worktree.key);
        const pullRequest = pullRequestFor(ref);
        const words = worktreeWords(worktree);
        return (
          <li key={worktree.key}>
            <button
              type="button"
              data-testid={testId}
              data-state={pixel}
              onClick={() => {
                onOpen(ref);
              }}
              className={`flex min-h-9 w-full items-center gap-2 px-2 py-1 text-left ${rowLook(false)} ${rowRing}`}
            >
              {pixel === "idle" && !hasSession(ref) ? (
                <span className="w-[6px] flex-none" />
              ) : (
                <StatusPixel state={pixel} size={6} label={pixelLabel(pixel)} />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span dir="ltr" className="truncate text-[12.5px] text-fg [unicode-bidi:isolate]">
                  <VisibleName text={workspaceLabel(project, worktree)} />
                </span>
                {words !== "" && (
                  <span data-testid={`${testId}-words`} className="text-[11.5px] text-dim">
                    {words}
                  </span>
                )}
              </span>
              {pullRequest !== null && (
                <span data-testid={`${testId}-pull-request`} className="flex-none">
                  <span className="sr-only">{readoutLabel(pullRequest)}</span>
                  <span aria-hidden="true" className="font-pixel text-[11px] text-dim uppercase">
                    #{pullRequest.number} {readoutShort(pullRequest)}
                  </span>
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
