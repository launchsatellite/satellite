import type { ReactNode } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";

function Centred({
  testId,
  title,
  children,
}: {
  testId: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="grid h-full grid-rows-[minmax(32px,2fr)_auto_minmax(32px,3fr)] justify-items-center p-8">
      <div data-testid={testId} className="row-start-2 max-w-[440px] text-center">
        <h2 className="font-display text-[24px] leading-7 font-bold tracking-[-0.02em] text-balance">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

export function FolderMissing({
  name,
  parent,
  missing,
  worktrees,
  workspaces,
}: {
  name: string;
  parent: string;
  missing: NonNullable<ProjectView["missing"]>;
  worktrees: string | undefined;
  workspaces: number;
}) {
  const kept =
    worktrees === undefined || workspaces === 0
      ? ""
      : workspaces === 1
        ? ` Its workspace's folder stays in ${worktrees} in the Satellite home.`
        : ` Its workspaces' folders stay in ${worktrees} in the Satellite home.`;
  return missing === "folder" ? (
    <Centred testId="folder-missing" title={`${name} isn't where it was`}>
      <p className="mt-3 text-[16px] text-fg2">
        {parent === ""
          ? `Put the folder back and Satellite finds it again, or remove the project.${kept}`
          : `Put it back in ${parent} and Satellite finds it again, or remove the project.${kept}`}
      </p>
    </Centred>
  ) : (
    <Centred testId="folder-missing" title={`${name} isn't a repository anymore`}>
      <p className="mt-3 text-[16px] text-fg2">
        The folder is still there, but it is no longer a git repository. Make it one again and
        Satellite finds it, or remove the project.{kept}
      </p>
    </Centred>
  );
}
