import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { inDeck } from "../../shared/deck.ts";
import { repeatedNames, shownProject } from "../../shared/project-names.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { workspaceLabel } from "../projects/use-projects.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { ProjectTile } from "../ui/project-tile.tsx";
import { withUniqueTestIds } from "../ui/unique-test-ids.ts";
import { VisibleName } from "../ui/visible-name.tsx";
import { WorkspaceIcon } from "../ui/workspace-icon.tsx";
import { Page } from "../window/page.tsx";
import type { Frame } from "../window/top-row.tsx";
import {
  reasonSentence,
  rowName,
  type InboxReason,
  type InboxRow,
  type InboxTarget,
} from "./inbox.ts";

interface InboxPageProps {
  rows: readonly InboxRow[];
  projects: readonly ProjectView[];
  isCloud: (projectId: string) => boolean;
  tileOf: (projectId: string) => string;
  onOpen: (target: InboxTarget) => void;
  onDismiss: (reasons: readonly InboxReason[]) => void;
  onBack: () => void;
  frame: Frame;
  edges: { left: number; right: number };
  start: ReactNode;
}
interface ShownRow {
  key: string;
  row: InboxRow;
  testId: string;
  label: string;
  project: string;
  sentence: string;
}

const itemButton = "button[data-reason]";

function countSentence(count: number): string {
  if (count === 0) return "Nothing needs you.";
  return count === 1 ? "1 workspace needs you." : `${String(count)} workspaces need you.`;
}

function shownRows(rows: readonly InboxRow[], projects: readonly ProjectView[]): ShownRow[] {
  const repeated = repeatedNames(projects);
  return withUniqueTestIds(
    rows.flatMap((row) => {
      const project = projects.find((listed) => listed.id === row.workspace.projectId);
      const workspace = project?.workspaces.find(
        (listed) => listed.key === row.workspace.workspace,
      );
      if (project === undefined || workspace === undefined) return [];
      return [
        {
          key: `${project.id}/${workspace.key}`,
          row,
          testId: `inbox-${project.name}-${workspace.name ?? "main"}`,
          label: workspaceLabel(project, workspace),
          project: inDeck(project.id) ? "" : shownProject(project, repeated),
          sentence: reasonSentence(row),
        },
      ];
    }),
  );
}

export function inboxCount(rows: readonly InboxRow[], projects: readonly ProjectView[]): number {
  return shownRows(rows, projects).length;
}

function hasSession(row: InboxRow): boolean {
  return row.reasons.some((reason) => reason.kind === "session");
}

function Item({
  shown: { row, testId, label, project, sentence },
  cloud,
  tile,
  onOpen,
  onDismiss,
  onFocus,
}: {
  shown: ShownRow;
  cloud: boolean;
  tile: string;
  onOpen: (target: InboxTarget) => void;
  onDismiss: (reasons: readonly InboxReason[]) => void;
  onFocus: () => void;
}) {
  const [first] = row.reasons;
  const full = rowName(label, cloud ? `${project} in the cloud` : project, sentence);
  return (
    <li
      className="group relative"
      onFocus={onFocus}
      onKeyDown={(event) => {
        if (event.key !== "Delete" && event.key !== "Backspace") return;
        event.preventDefault();
        if (!event.repeat) onDismiss(row.reasons);
      }}
    >
      <button
        type="button"
        data-testid={testId}
        data-reason={first?.kind}
        aria-label={full}
        onClick={() => {
          if (first !== undefined) onOpen(first);
        }}
        className="grid w-full grid-cols-[18px_minmax(0,1fr)] items-center gap-x-3 gap-y-[3px] rounded-[10px] border border-line bg-win py-[11px] pr-[96px] pl-[14px] phone:min-h-16 phone:pr-[56px] text-left text-[13px] hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      >
        <span className="row-span-2 flex self-start pt-px">
          <ProjectTile projectId={tile} size={18} />
        </span>
        <span className="flex min-w-0 items-center gap-[7px]">
          <span className="flex flex-none">
            <WorkspaceIcon state="needs-you" />
          </span>
          <span data-testid={`${testId}-name`} className="min-w-0 truncate font-semibold text-fg">
            <VisibleName text={label} />
          </span>
          {project !== "" && (
            <span className="min-w-0 shrink-[2] truncate text-[12px] text-dim">{project}</span>
          )}
          {cloud && (
            <span
              data-testid={`${testId}-cloud`}
              className="flex h-5 flex-none items-center gap-[5px] rounded-[6px] border border-line px-[6px] text-[11px] text-fg2"
            >
              <Icon name="cloud" size={12} />
              Cloud
            </span>
          )}
        </span>
        <span
          data-testid={`${testId}-reason`}
          className="min-w-0 text-[12.5px] wrap-anywhere text-fg2"
        >
          {sentence}
        </span>
      </button>
      <span className="absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 phone:right-1 touch:opacity-100">
        <Button
          variant="primary"
          size="small"
          className="phone:hidden"
          testId={`${testId}-open`}
          onClick={() => {
            if (first !== undefined) onOpen(first);
          }}
        >
          {first?.kind === "pull-request" ? "Open Ready" : "Open"}
        </Button>
        <Button
          variant="ghost"
          size="small"
          icon="close"
          label="Dismiss"
          tooltip={`Dismiss ${visibleText(label)}`}
          testId={`${testId}-dismiss`}
          onClick={() => {
            onDismiss(row.reasons);
          }}
        />
      </span>
    </li>
  );
}

export function InboxPage({
  rows,
  projects,
  isCloud,
  tileOf,
  onOpen,
  onDismiss,
  onBack,
  frame,
  edges,
  start,
}: InboxPageProps) {
  const shown = shownRows(rows, projects);
  const keys = shown.map(({ key }) => key).join("\n");
  const list = useRef<HTMLDivElement>(null);
  const focused = useRef<string | null>(null);
  const before = useRef<string[]>([]);
  useLayoutEffect(() => {
    const now = keys === "" ? [] : keys.split("\n");
    const was = before.current;
    before.current = now;
    const key = focused.current;
    if (key === null || now.includes(key)) return;
    focused.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body && active.isConnected) return;
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>(itemButton) ?? [])];
    const next = buttons[Math.min(was.indexOf(key), buttons.length - 1)] ?? list.current;
    next?.focus();
  }, [keys]);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>(itemButton) ?? [])];
    const item = document.activeElement?.closest("li") ?? null;
    const at = buttons.findIndex((button) => button.closest("li") === item);
    if (at === -1) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[Math.min(Math.max(at + step, 0), buttons.length - 1)]?.focus();
  };
  const groups = [
    {
      title: "Sessions",
      testId: "inbox-sessions",
      listed: shown.filter(({ row }) => hasSession(row)),
    },
    {
      title: "Pull requests",
      testId: "inbox-pull-requests",
      listed: shown.filter(({ row }) => !hasSession(row)),
    },
  ];
  return (
    <Page
      here="Inbox"
      title="Inbox"
      lead={countSentence(shown.length)}
      testId="inbox-page"
      returnTo="inbox-open"
      onBack={onBack}
      frame={frame}
      edges={edges}
      start={start}
      focusFirst={itemButton}
      end={
        <span
          aria-hidden="true"
          className={`font-pixel text-[11px] ${shown.length > 0 ? "text-sigfg" : "text-dim"}`}
        >
          {shown.length}
        </span>
      }
    >
      <span role="status" className="sr-only">
        {countSentence(shown.length)}
      </span>
      <div
        ref={list}
        tabIndex={-1}
        data-testid="inbox"
        onKeyDown={move}
        className="flex flex-col gap-[6px] outline-none"
      >
        {shown.length === 0 ? (
          <div
            data-testid="inbox-empty"
            className="flex flex-col items-center justify-center gap-1 py-16 text-center text-[13px] text-fg2"
          >
            <span className="text-[14px] font-semibold text-fg">Nothing needs you</span>
            <span>Sessions that ask and pull requests that need you show here.</span>
          </div>
        ) : (
          <>
            {groups.map(({ title, testId, listed }) =>
              listed.length === 0 ? null : (
                <section
                  key={title}
                  aria-label={title}
                  data-testid={testId}
                  className="flex flex-col gap-[6px]"
                >
                  <h3 className="flex items-center justify-between px-1 pt-3 text-[12px] font-semibold text-dim">
                    {title}
                    <span className="font-pixel font-normal">{listed.length}</span>
                  </h3>
                  <ul className="flex flex-col gap-[6px]">
                    {listed.map((each) => (
                      <Item
                        key={each.key}
                        shown={each}
                        cloud={isCloud(each.row.workspace.projectId)}
                        tile={tileOf(each.row.workspace.projectId)}
                        onOpen={onOpen}
                        onDismiss={onDismiss}
                        onFocus={() => {
                          focused.current = each.key;
                        }}
                      />
                    ))}
                  </ul>
                </section>
              ),
            )}
          </>
        )}
      </div>
    </Page>
  );
}
