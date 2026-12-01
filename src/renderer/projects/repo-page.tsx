import type { ReactNode } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { Page } from "../window/page.tsx";
import type { Frame } from "../window/top-row.tsx";

interface RepoPageProps {
  project: ProjectView;
  sessions: number;
  onOpenRepo: () => void;
  onRemove: () => void;
  onBack: () => void;
  frame: Frame;
  edges: { left: number; right: number };
  start: ReactNode;
}

const states = {
  folder: "Its folder isn't where it was",
  repository: "Its folder isn't a git repository anymore",
};

function workspacesWords(project: ProjectView): string {
  const others = project.workspaces.filter(({ key }) => key !== "main");
  const outside = others.filter((workspace) => workspace.outside).length;
  if (others.length === 0) return "None besides main";
  if (outside === others.length) return `${String(outside)} made elsewhere`;
  const own = `${String(others.length - outside)} in Satellite's worktrees`;
  return outside === 0 ? own : `${own}, ${String(outside)} made elsewhere`;
}

function Fact({ term, testId, children }: { term: string; testId: string; children: ReactNode }) {
  return (
    <div className="grid min-h-10 grid-cols-[112px_minmax(0,1fr)] items-baseline gap-3 border-t border-line px-[14px] py-[10px] text-[13px] first:border-t-0">
      <dt className="text-dim">{term}</dt>
      <dd data-testid={testId} className="break-words text-fg select-text">
        {children}
      </dd>
    </div>
  );
}

function Path({ text }: { text: string }) {
  return (
    <span
      dir="ltr"
      className="font-mono text-[12px] break-all whitespace-pre-wrap [unicode-bidi:isolate]"
    >
      <VisibleName text={text} />
    </span>
  );
}

export function RepoPage({
  project,
  sessions,
  onOpenRepo,
  onRemove,
  onBack,
  frame,
  edges,
  start,
}: RepoPageProps) {
  const branch = project.workspaces.find(({ key }) => key === "main")?.branch ?? null;
  return (
    <Page
      parent={{ name: project.name, onOpen: onOpenRepo }}
      here="About this repo"
      title={visibleText(project.name)}
      lead="Where this repo is and what Satellite keeps for it."
      testId="repo-page"
      returnTo="about-repo"
      onBack={onBack}
      frame={frame}
      edges={edges}
      focusFirst="[data-testid='repo-page-back']"
      start={start}
    >
      <dl className="flex-none overflow-hidden rounded-[10px] border border-line">
        <Fact term="Folder" testId="repo-folder">
          <Path text={project.folder} />
        </Fact>
        {project.missing !== null && (
          <Fact term="State" testId="repo-state">
            {states[project.missing]}
          </Fact>
        )}
        {branch !== null && (
          <Fact term="Branch" testId="repo-branch">
            <Path text={branch} />
          </Fact>
        )}
        <Fact term="Workspaces" testId="repo-workspaces">
          {workspacesWords(project)}
        </Fact>
        {project.worktrees !== undefined && (
          <Fact term="Worktrees" testId="repo-worktrees">
            <Path text={project.worktrees} /> in the Satellite home
          </Fact>
        )}
        <Fact term="Open sessions" testId="repo-sessions">
          {String(sessions)}
        </Fact>
      </dl>
      <section
        aria-label="Remove this repo"
        className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-6"
      >
        <div className="flex min-w-[240px] flex-1 flex-col gap-1">
          <h3 className="text-[13px] font-semibold">Remove this repo</h3>
          <p className="text-[13px] text-fg2">
            Satellite forgets it and leaves its folder where it is. It asks first.
          </p>
        </div>
        <Button variant="danger" onClick={onRemove} testId="remove-project">
          Remove this repo
        </Button>
      </section>
    </Page>
  );
}
