import { Checkbox } from "@base-ui/react/checkbox";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ProjectView, WorkspaceView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { workspaceLabel } from "../projects/use-projects.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Icon } from "../ui/icon.tsx";
import { withUniqueTestIds } from "../ui/unique-test-ids.ts";
import { VisibleName } from "../ui/visible-name.tsx";
import {
  ArchiveBlockers,
  ArchiveLosses,
  IgnoredRow,
  blocked,
  losesWork,
  type Inspected,
} from "./archive-dialog.tsx";

export interface MergedWorkspace {
  project: ProjectView;
  workspace: WorkspaceView;
  repo: string;
}
export interface ArchivedWorkspace extends MergedWorkspace {
  leftover: string | null;
}
type Look =
  | { kind: "checking" }
  | { kind: "unreadable"; message: string; failure: string | null }
  | { kind: "ready"; view: Inspected; checked: boolean; failure: string | null };
interface Entry extends MergedWorkspace {
  key: string;
  testId: string;
  look: Look;
}

interface ArchiveMergedDialogProps {
  merged: readonly MergedWorkspace[];
  onClose: () => void;
  onArchived: (archived: ArchivedWorkspace) => void;
  onFinished: (archived: readonly ArchivedWorkspace[], failed: number) => void;
}

function keyOf({ project, workspace }: MergedWorkspace): string {
  return `${project.id}/${workspace.key}`;
}

function keepsWork(view: Inspected): boolean {
  const { commits } = view;
  return (
    losesWork(view) ||
    commits.kind === "no-remote" ||
    (commits.kind === "unpushed" && commits.count > 0)
  );
}

function readyLook(view: Inspected, failure: string | null): Look {
  return {
    kind: "ready",
    view,
    checked: failure === null && !keepsWork(view) && !blocked(view),
    failure,
  };
}

function movedSentence(merged: string | null, now: string | null): string {
  const was = merged === null ? "no branch" : `the branch ${merged}`;
  const is = now ?? "no branch";
  return `Its pull request merged from ${was}, but the worktree is on ${is} now, so Satellite leaves it.`;
}

async function inspect({ project, workspace }: MergedWorkspace, failure: string | null) {
  const result = await invoke("workspaces.inspect", {
    projectId: project.id,
    workspaceId: workspace.key,
  });
  if (!result.ok) {
    return { kind: "unreadable", message: result.error.message, failure } satisfies Look;
  }
  if (result.value.branch !== workspace.branch) {
    const message = movedSentence(workspace.branch, result.value.branch);
    return { kind: "unreadable", message, failure } satisfies Look;
  }
  return readyLook(result.value, failure);
}

function chosen(entry: Entry): entry is Entry & { look: Extract<Look, { kind: "ready" }> } {
  return entry.look.kind === "ready" && entry.look.checked && !blocked(entry.look.view);
}

function Body({
  entry,
  onCheck,
  onRetry,
  disabled,
}: {
  entry: Entry;
  onCheck: (on: boolean) => void;
  onRetry: () => void;
  disabled: boolean;
}) {
  const { look, project, workspace, repo } = entry;
  const name = workspaceLabel(project, workspace);
  const open = look.kind === "ready" && !blocked(look.view);
  const failure =
    look.kind === "unreadable"
      ? look.failure === null
        ? look.message
        : `${look.failure} ${look.message}`
      : look.kind === "ready"
        ? look.failure
        : null;
  return (
    <section data-testid={entry.testId} className="flex flex-col gap-1">
      <label className="flex min-h-8 items-center gap-[10px] text-[13px] font-semibold text-fg">
        <Checkbox.Root
          checked={look.kind === "ready" && look.checked}
          disabled={disabled || !open}
          onCheckedChange={onCheck}
          data-testid={`${entry.testId}-check`}
          className="flex size-4 flex-none items-center justify-center rounded-[4px] border border-ctl bg-bg text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-[checked]:border-accent data-[checked]:bg-accent data-[disabled]:opacity-[0.38]"
        >
          <Checkbox.Indicator className="flex">
            <Icon name="check" size={12} />
          </Checkbox.Indicator>
        </Checkbox.Root>
        <span className="min-w-0 break-words">
          <VisibleName text={name} />
          <span className="font-normal text-dim">
            {" in "}
            <VisibleName text={repo} />
          </span>
        </span>
      </label>
      <div className="pl-[26px]">
        {look.kind === "checking" && (
          <p role="status" className="py-[6px] text-[13px] text-dim">
            {visibleText(`Checking ${name}…`)}
          </p>
        )}
        {look.kind === "ready" && (
          <>
            <ArchiveLosses view={look.view} />
            <ArchiveBlockers name={name} view={look.view} />
          </>
        )}
        {(failure !== null || (look.kind === "ready" && blocked(look.view))) && (
          <div className="flex flex-col items-start gap-2 py-[6px]">
            {failure !== null && (
              <p
                role="alert"
                data-testid={`${entry.testId}-failure`}
                className="text-[13px] text-danger"
              >
                {visibleText(failure)}
              </p>
            )}
            <Button
              variant="secondary"
              size="small"
              onClick={onRetry}
              disabled={disabled}
              testId={`${entry.testId}-retry`}
            >
              Try again
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

export function ArchiveMergedDialog({
  merged,
  onClose,
  onArchived,
  onFinished,
}: ArchiveMergedDialogProps) {
  const alive = useRef(true);
  const live = () => alive.current;
  const [archiving, setArchiving] = useState(false);
  const [entries, setEntries] = useState<Entry[]>(() =>
    withUniqueTestIds(
      merged.map((one) => ({
        ...one,
        key: keyOf(one),
        testId: `archive-merged-${one.project.name}-${one.workspace.name ?? "main"}`,
        look: { kind: "checking" } satisfies Look,
      })),
    ),
  );
  const setLook = (key: string, look: (entry: Entry) => Look) => {
    setEntries((current) =>
      current.map((entry) => (entry.key === key ? { ...entry, look: look(entry) } : entry)),
    );
  };

  useEffect(() => {
    alive.current = true;
    const run = { stopped: false };
    void (async () => {
      for (const one of merged) {
        const look = await inspect(one, null);
        if (run.stopped) return;
        setLook(keyOf(one), () => look);
      }
    })();
    return () => {
      run.stopped = true;
      alive.current = false;
    };
  }, [merged]);

  const checking = entries.some((entry) => entry.look.kind === "checking");
  const picked = entries.filter(chosen);

  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement && active.closest("[role='dialog']") !== null) return;
    if (archiving) return;
    document.querySelector<HTMLElement>("[data-testid='archive-merged-cancel']")?.focus();
  }, [checking, archiving]);

  const retry = (entry: Entry) => {
    setLook(entry.key, () => ({ kind: "checking" }));
    void inspect(entry, null).then((look) => {
      if (live()) setLook(entry.key, () => look);
    });
  };

  const archive = async () => {
    if (archiving || checking || picked.length === 0) return;
    setArchiving(true);
    const archived: ArchivedWorkspace[] = [];
    let failed = 0;
    for (const entry of picked) {
      const result = await invoke("workspaces.archive", {
        projectId: entry.project.id,
        workspaceId: entry.workspace.key,
        fingerprint: entry.look.view.fingerprint,
      });
      if (!live()) return;
      if (result.ok) {
        const done = {
          project: entry.project,
          workspace: entry.workspace,
          repo: entry.repo,
          leftover: result.value.leftover,
        };
        archived.push(done);
        onArchived(done);
        setEntries((current) => current.filter((one) => one.key !== entry.key));
        continue;
      }
      failed += 1;
      const look = await inspect(entry, result.error.message);
      if (!live()) return;
      setLook(entry.key, () => look);
    }
    setArchiving(false);
    onFinished(archived, failed);
  };

  const anyLoss = picked.some((entry) => losesWork(entry.look.view));
  const count = picked.length;
  return (
    <Dialog
      title="Archive merged workspaces"
      description="Their pull requests are merged. Archiving removes each checked worktree and keeps its branch, and sessions and terminals running in one stop first."
      testId="archive-merged-dialog"
      onClose={onClose}
      closable={!archiving}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={archiving}
            testId="archive-merged-cancel"
          >
            {entries.length === 0 ? "Close" : "Cancel"}
          </Button>
          {entries.length > 0 && (
            <Button
              variant={anyLoss ? "danger" : "primary"}
              onClick={() => {
                void archive();
              }}
              disabled={archiving || checking || count === 0}
              testId="archive-merged-confirm"
            >
              {archiving
                ? "Archiving…"
                : `Archive ${count === 1 ? "1 workspace" : `${String(count)} workspaces`}${anyLoss ? " anyway" : ""}`}
            </Button>
          )}
        </>
      }
    >
      {entries.map((entry) => (
        <Body
          key={entry.key}
          entry={entry}
          disabled={archiving}
          onRetry={() => {
            retry(entry);
          }}
          onCheck={(on) => {
            setLook(entry.key, (current) =>
              current.look.kind === "ready" ? { ...current.look, checked: on } : current.look,
            );
          }}
        />
      ))}
      {entries.length > 0 && <IgnoredRow />}
    </Dialog>
  );
}
