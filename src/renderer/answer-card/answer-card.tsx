import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ProjectView } from "../../shared/bridge-contract.ts";
import { repeatedNames, shownProject } from "../../shared/project-names.ts";
import { inDeck } from "../../shared/deck.ts";
import { placeName, sessionSentence, type SessionReason } from "../inbox/inbox.ts";
import { workspaceLabel } from "../projects/use-projects.ts";
import { Button } from "../ui/button.tsx";
import { ProjectTile } from "../ui/project-tile.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { WorkspaceIcon } from "../ui/workspace-icon.tsx";
import type { CardTurn } from "./card-queue.ts";

export interface CardSlot {
  tab: string;
  slot: HTMLElement;
}

interface AnswerCardProps {
  turn: CardTurn | undefined;
  waiting: ReadonlySet<string>;
  projects: readonly ProjectView[];
  onSlot: (slot: CardSlot | null) => void;
  onOpenWorkspace: (reason: SessionReason) => void;
  onDismiss: (reasons: readonly SessionReason[]) => void;
}
interface Named {
  reason: SessionReason;
  label: string;
  project: string;
  agent: string;
}

const doneMs = 1500;
const narrowCentre = 520;
const cardLook = "rounded-[10px] border bg-raised text-[13px] text-fg shadow-raised";

function named(reason: SessionReason, projects: readonly ProjectView[]): Named | undefined {
  const project = projects.find((listed) => listed.id === reason.workspace.projectId);
  const workspace = project?.workspaces.find((listed) => listed.key === reason.workspace.workspace);
  if (project === undefined || workspace === undefined) return undefined;
  return {
    reason,
    label: workspaceLabel(project, workspace),
    project: inDeck(project.id) ? "" : shownProject(project, repeatedNames(projects)),
    agent: reason.agent,
  };
}

function Lead({ shown, waiting }: { shown: Named; waiting: boolean }) {
  return (
    <>
      <span className="flex flex-none">
        <ProjectTile projectId={shown.reason.workspace.projectId} size={14} />
      </span>
      <span className="flex flex-none">
        <WorkspaceIcon state={waiting ? "needs-you" : "working"} />
      </span>
    </>
  );
}

export function AnswerCard({
  turn,
  waiting,
  projects,
  onSlot,
  onOpenWorkspace,
  onDismiss,
}: AnswerCardProps) {
  const shown = turn === undefined ? undefined : named(turn.reason, projects);
  const tab = shown?.reason.tab;
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState<Named | null>(null);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const before = useRef<Element | null>(null);
  const last = useRef<Named | undefined>(undefined);
  const opened = open !== null && open === tab ? shown : undefined;

  const giveBack = () => {
    const held = document.activeElement;
    const free = held === null || held === document.body || card.current?.contains(held) === true;
    if (!free) return;
    const kept = before.current;
    before.current = null;
    if (kept instanceof HTMLElement && kept.isConnected) kept.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const was = last.current;
    last.current = opened;
    if (was === undefined || was.reason.tab === tab) return;
    setOpen(null);
    if (!waiting.has(was.reason.tab)) setDone(was);
    giveBack();
  }, [opened, tab, waiting]);
  useLayoutEffect(() => {
    if (tab === undefined) giveBack();
  }, [tab]);

  useEffect(() => {
    if (done === null) return;
    const timer = window.setTimeout(() => {
      setDone(null);
    }, doneMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [done]);

  const folded = opened === undefined;
  useEffect(() => {
    if (!folded || !refocus.current) return;
    refocus.current = false;
    trigger.current?.focus({ preventScroll: true });
  }, [folded]);

  const openTab = opened?.reason.tab;
  useLayoutEffect(() => {
    onSlot(openTab !== undefined && slot !== null ? { tab: openTab, slot } : null);
  }, [openTab, slot, onSlot]);

  useEffect(() => {
    if (openTab !== undefined) return;
    const track = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || card.current?.contains(target) === true) return;
      if (event.type === "focusin") before.current = target;
      else if (event.relatedTarget === null && document.activeElement !== target) {
        before.current = null;
      }
    };
    document.addEventListener("focusin", track);
    document.addEventListener("focusout", track);
    return () => {
      document.removeEventListener("focusin", track);
      document.removeEventListener("focusout", track);
    };
  }, [openTab]);

  useEffect(() => {
    if (openTab === undefined) return;
    const fold = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[role="dialog"]') !== null) return;
      if (target instanceof Node && card.current?.contains(target) === true) return;
      before.current = null;
      setOpen(null);
    };
    document.addEventListener("pointerdown", fold, true);
    return () => {
      document.removeEventListener("pointerdown", fold, true);
    };
  }, [openTab]);

  if (done !== null && opened === undefined) {
    return (
      <div className="absolute right-4 bottom-4 z-30 w-[min(360px,calc(100%-32px))]">
        <div
          data-testid="answer-card-done"
          role="status"
          className={`flex h-11 items-center gap-2 border-line px-3 ${cardLook}`}
        >
          <Lead shown={done} waiting={false} />
          <span className="min-w-0 truncate font-semibold">
            <VisibleName text={done.label} />
          </span>
          <span className="text-fg2">Back to work</span>
        </div>
      </div>
    );
  }
  if (shown === undefined || turn === undefined) return null;
  const sentence = sessionSentence([shown.reason]);
  const more = turn.more > 0 && (
    <p
      data-testid="answer-card-more"
      className="px-1 pt-[6px] text-right font-pixel text-[11px] text-dim"
    >
      {turn.more} more
    </p>
  );
  if (opened !== undefined) {
    return (
      <div
        ref={card}
        data-answer-card=""
        data-testid="answer-card"
        data-open="true"
        className="absolute right-4 bottom-4 z-30 w-[min(600px,calc(100%-32px))]"
      >
        <section
          aria-label={`${placeName(opened.label, opened.project)}. ${sentence}`}
          className={`flex flex-col border-signal ${cardLook}`}
        >
          <div className="flex h-11 items-center gap-2 pr-2 pl-3">
            <Lead shown={opened} waiting />
            <button
              type="button"
              data-testid="answer-card-name"
              onClick={() => {
                onOpenWorkspace(opened.reason);
              }}
              className="flex min-w-0 items-baseline gap-[6px] rounded-[4px] text-left hover:underline hover:underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span className="min-w-0 truncate font-semibold">
                <VisibleName text={opened.label} />
              </span>
              <span className="truncate text-[12px] text-dim">
                {opened.project === "" ? opened.agent : `${opened.project} · ${opened.agent}`}
              </span>
            </button>
            <span className="ml-auto flex-none">
              <Button
                onClick={() => {
                  setOpen(null);
                  refocus.current = true;
                }}
                variant="ghost"
                size="small"
                icon="chevron-down"
                label="Fold"
                testId="answer-card-fold"
              />
            </span>
          </div>
          <div className="px-[10px] pb-[10px]">
            <div
              data-testid="answer-card-terminal"
              className="h-[300px] overflow-hidden rounded-[8px] border border-line bg-bg p-2"
            >
              <div ref={setSlot} className="relative h-full" />
            </div>
          </div>
        </section>
        {more}
      </div>
    );
  }
  return (
    <div
      ref={card}
      data-answer-card=""
      data-testid="answer-card"
      data-open="false"
      className="absolute right-4 bottom-4 z-30 w-[min(360px,calc(100%-32px))]"
    >
      <div className={`flex h-11 items-center gap-1 border-signal pr-2 ${cardLook}`}>
        <button
          type="button"
          ref={trigger}
          data-testid="answer-card-open"
          aria-label={`${placeName(shown.label, shown.project)}. ${sentence} Answer here.`}
          onClick={(event) => {
            const centre = event.currentTarget.closest("main")?.clientWidth ?? 0;
            if (centre < narrowCentre) {
              onOpenWorkspace(shown.reason);
              return;
            }
            setOpen(shown.reason.tab);
          }}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-l-[10px] pl-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <Lead shown={shown} waiting />
          <span className="max-w-[60%] min-w-0 shrink-0 truncate font-semibold">
            <VisibleName text={shown.label} />
          </span>
          <span className="min-w-0 truncate text-fg2">{sentence}</span>
        </button>
        <Button
          onClick={(event) => {
            onDismiss([shown.reason]);
            if (event.detail > 0) giveBack();
          }}
          variant="ghost"
          size="small"
          icon="close"
          label="Dismiss"
          testId="answer-card-dismiss"
        />
      </div>
      {more}
    </div>
  );
}
