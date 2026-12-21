import { CommandButton } from "../commands/commands-context.tsx";
import { useRef, type ReactNode } from "react";
import type { CloudCopyView, WorkspaceView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { focusOnLeave } from "../ui/focus-on-leave.ts";
import { Icon } from "../ui/icon.tsx";
import { useSharedNow } from "../ui/shared-now.ts";
import { VisibleName } from "../ui/visible-name.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";
import { CopyReadout } from "./tucked-card.tsx";
import { copyActs, deletionSentence, waitingWords, type CopyAct } from "./cloud-words.ts";

export function CloudHeader({
  name,
  tile,
  workspace,
  copy,
  railHidden,
  frame,
  edges,
  lead,
}: {
  name: string;
  tile?: ReactNode;
  workspace: WorkspaceView;
  copy: CloudCopyView;
  railHidden: boolean;
  frame: Frame;
  edges: { left: number; right: number };
  lead: ReactNode;
}) {
  return (
    <TopRow
      as="header"
      frame={frame}
      left={edges.left}
      right={edges.right}
      pad={[16, 10]}
      testId="cloud-header"
      focusable
      className="h-12 min-w-0 gap-[10px] border-b border-line whitespace-nowrap focus:outline-none"
    >
      {lead}
      <h1
        data-testid="workspace-title"
        className="flex min-w-0 flex-none items-center gap-2 truncate text-[14px] font-semibold"
      >
        {tile}
        <VisibleName text={name} />
      </h1>
      {workspace.branch !== null && (
        <span className="min-w-0 truncate font-mono text-[12px] text-dim">
          <VisibleName text={workspace.branch} />
        </span>
      )}
      <span className="flex-1" />
      <span
        data-testid="cloud-chip"
        className="flex h-6 flex-none items-center gap-[6px] rounded-[6px] border border-line px-2 text-[12px] text-fg2"
      >
        <Icon name="cloud" size={12} />
        Cloud
        <CopyReadout copy={copy} />
      </span>
      {railHidden && (
        <CommandButton
          command="rail.toggle"
          variant="ghost"
          size="small"
          icon="rail"
          label="Show the rail"
          tooltip="Show the rail"
          expanded={false}
          testId="rail-show"
        />
      )}
    </TopRow>
  );
}

export function CloudWaiting({
  copy,
  onAct,
  onKeep,
  onShowPage,
  pageLabel = "Show its steps",
  onConnect,
}: {
  copy: CloudCopyView;
  onAct: (act: CopyAct) => void;
  onKeep: (() => void) | undefined;
  onShowPage: (() => void) | undefined;
  pageLabel?: string | undefined;
  onConnect: (() => void) | undefined;
}) {
  const now = useSharedNow();
  const { text, act } =
    onConnect === undefined
      ? waitingWords(copy, now)
      : {
          text: "Vercel is signed out. This is the copy as Satellite last saw it.",
          act: null,
        };
  const offered = copyActs(copy).find((one) => one.act === act);
  const said = useRef<HTMLParagraphElement>(null);
  return (
    <div className="grid flex-1 grid-rows-[minmax(24px,2fr)_auto_minmax(24px,3fr)] justify-items-center overflow-y-auto p-6 text-center">
      <div className="row-start-2 flex flex-col items-center gap-6">
        <p
          ref={said}
          role="status"
          tabIndex={-1}
          data-testid="cloud-waiting"
          className="max-w-[480px] text-[16px] text-fg2 outline-none"
        >
          {text}
          {copy.problem !== null && (
            <span className="mt-2 block text-[14px] [overflow-wrap:anywhere] text-dim">
              {visibleText(copy.problem)}
            </span>
          )}
        </p>
        {onConnect !== undefined && (
          <Button size="large" testId="cloud-waiting-connect" onClick={onConnect}>
            Connect Vercel
          </Button>
        )}
        {offered !== undefined && (
          <div
            ref={focusOnLeave(() => said.current)}
            className="flex flex-wrap justify-center gap-3"
          >
            <Button
              size="large"
              testId={`cloud-waiting-${offered.act}`}
              onClick={() => {
                onAct(offered);
              }}
            >
              {act === "wake" ? "Wake the copy" : "Remove the copy…"}
            </Button>
            {act === "wake" && onKeep !== undefined && deletionSentence(copy, now) !== null && (
              <Button variant="secondary" size="large" testId="cloud-waiting-keep" onClick={onKeep}>
                Keep the copy
              </Button>
            )}
          </div>
        )}
        {act === "page" && onShowPage !== undefined && (
          <Button size="large" testId="cloud-waiting-page" onClick={onShowPage}>
            {pageLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
