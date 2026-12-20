import { CommandButton } from "../commands/commands-context.tsx";
import type { ReactNode } from "react";
import type { CloudCopyView, WorkspaceView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { TopRow, type Frame } from "../window/top-row.tsx";
import { CopyReadout } from "./tucked-card.tsx";
import { waitingWords } from "./cloud-words.ts";

export function CloudHeader({
  name,
  workspace,
  copy,
  railHidden,
  frame,
  edges,
  lead,
}: {
  name: string;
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
        className="min-w-0 flex-none truncate text-[14px] font-semibold"
      >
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
          testId="rail-show"
        />
      )}
    </TopRow>
  );
}

export function CloudWaiting({
  copy,
  onWake,
  onShowPage,
  onConnect,
}: {
  copy: CloudCopyView;
  onWake: () => void;
  onShowPage: (() => void) | undefined;
  onConnect: (() => void) | undefined;
}) {
  const { text, act } =
    onConnect === undefined
      ? waitingWords(copy)
      : {
          text: "Vercel is signed out. This is the copy as Satellite last saw it.",
          act: null,
        };
  return (
    <div className="grid flex-1 grid-rows-[minmax(24px,2fr)_auto_minmax(24px,3fr)] justify-items-center overflow-y-auto p-6 text-center">
      <div className="row-start-2 flex flex-col items-center gap-6">
        <p role="status" data-testid="cloud-waiting" className="max-w-[480px] text-[16px] text-fg2">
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
        {act === "wake" && (
          <Button size="large" testId="cloud-waiting-wake" onClick={onWake}>
            Wake the copy
          </Button>
        )}
        {act === "page" && onShowPage !== undefined && (
          <Button size="large" testId="cloud-waiting-page" onClick={onShowPage}>
            Show its steps
          </Button>
        )}
      </div>
    </div>
  );
}
