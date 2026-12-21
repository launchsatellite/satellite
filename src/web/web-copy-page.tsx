import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { OfferedAgentsProvider, useAgentChoices } from "../renderer/agents/agents-context.tsx";
import { agentIn, choiceOf, choicesIn } from "../renderer/agents/agent-choices.ts";
import { CloudHeader, CloudWaiting } from "../renderer/cloud/cloud-centre.tsx";
import { cloudPlace } from "../renderer/cloud/cloud-places.ts";
import type { CopyAct } from "../renderer/cloud/cloud-words.ts";
import { createCommandRegistry } from "../renderer/commands/command-registry.ts";
import { CommandsProvider } from "../renderer/commands/commands-context.tsx";
import { CloseSessionDialog } from "../renderer/sessions/close-session-dialog.tsx";
import { LinkDialog } from "../renderer/sessions/link-dialog.tsx";
import type { CentreFiles } from "../renderer/sessions/session-tabs.tsx";
import { SessionsPane } from "../renderer/sessions/sessions-pane.tsx";
import { useCloseSession } from "../renderer/sessions/use-close-session.ts";
import { tabLimitSentence, type Sessions } from "../renderer/sessions/use-sessions.ts";
import { PasteDialog } from "../renderer/terminal/paste-dialog.tsx";
import { DeckTile } from "../renderer/ui/deck-tile.tsx";
import type { Notify } from "../renderer/ui/toast.tsx";
import type { AgentKey, CloudCopyView, WorkspaceRef } from "../shared/bridge-contract.ts";
import { visibleText } from "../shared/visible-text.ts";
import { useBackCloses } from "./use-back-closes.ts";
import { WebCopySteps } from "./web-copy-steps.tsx";
import { webEdges, webFrame } from "./web-frame.ts";
import type { WebPlaces } from "./web-places.ts";

export type HeldPlace = Pick<ComponentProps<typeof SessionsPane>, "holder" | "lead">;

const nothing = () => undefined;
const noFiles: CentreFiles = {
  ...{ paths: [], active: null, front: false, onActivate: nothing, onClose: nothing, diff: null },
  views: {
    ...{ open: [], offered: [], front: null },
    ...{ onOpen: nothing, onActivate: nothing, onClose: nothing },
  },
};

function CopySessions({
  copy: { id, agent: first, agents },
  here,
  held,
  places,
  sessions,
  newSessionRef,
  notify,
}: {
  copy: CloudCopyView;
  here: WorkspaceRef;
  held: HeldPlace;
  places: WebPlaces;
  sessions: Sessions;
  newSessionRef: RefObject<(() => void) | null>;
  notify: Notify;
}) {
  const choices = useAgentChoices();
  const offered = useMemo(() => choicesIn(choices, agents), [choices, agents]);
  const [used, setUsed] = useState<AgentKey>(first);
  const agent = agentIn(offered, choiceOf(choices, used));
  const shown = useMemo(
    () => ({
      ...sessions,
      all: sessions.all.filter(({ workspace }) => workspace.projectId === id),
    }),
    [sessions, id],
  );
  const { detachCopy } = sessions;
  useEffect(
    () => () => {
      detachCopy(id);
    },
    [detachCopy, id],
  );
  const closing = useCloseSession(sessions);
  const [link, setLink] = useState<string | null>(null);
  const [pasting, setPasting] = useState<{ text: string; paste: () => void } | null>(null);
  const askPaste = useCallback((text: string, paste: () => void) => {
    setPasting({ text, paste });
  }, []);
  const { open, openTerminal } = sessions;
  const registry = useMemo(() => {
    const opens = (run: () => boolean) => () => {
      if (!run()) notify(tabLimitSentence, "error");
    };
    const starts = (one: AgentKey) => opens(() => open(here, one, false));
    return createCommandRegistry([
      {
        ...{ id: "session.new", title: `New ${agent.name} session`, available: true },
        run: starts(agent.agent),
      },
      ...offered.map(({ agent: one, name }) => ({
        ...{ id: `agent.${one}` as const, title: `Start ${name}`, available: true },
        run: starts(one),
      })),
      {
        ...{ id: "terminal.open", title: "Open the terminal", available: true },
        run: opens(() => openTerminal(here)),
      },
    ]);
  }, [agent, offered, here, open, openTerminal, notify]);
  useEffect(() => {
    newSessionRef.current = registry.get("session.new")?.run ?? null;
    return () => {
      newSessionRef.current = null;
    };
  }, [registry, newSessionRef]);
  const { question } = closing;
  useBackCloses(places, link !== null || pasting !== null || question !== null, () => {
    setLink(null);
    setPasting(null);
    closing.cancel();
  });
  return (
    <CommandsProvider registry={registry}>
      <div className="flex min-h-0 flex-1 flex-col">
        <OfferedAgentsProvider value={offered}>
          <SessionsPane
            agent={agent.agent}
            onAgentUsed={setUsed}
            sessions={shown}
            selected={here}
            {...held}
            {...{ tiled: null, card: null }}
            files={noFiles}
            fileHost={nothing}
            {...{ diffPane: null, viewPane: null }}
            onSessionsFront={nothing}
            closing={closing.checking}
            onCloseSession={closing.ask}
            onMoveSession={sessions.move}
            resumeAllowed={false}
            onAskLink={setLink}
            onAskPaste={askPaste}
            notify={notify}
            onScreen={nothing}
            isCovered={false}
          />
        </OfferedAgentsProvider>
      </div>
      {link !== null && (
        <LinkDialog
          key={link}
          address={link}
          description="The text in the terminal points to this address. Check it before you open it."
          onClose={() => {
            setLink(null);
          }}
          notify={notify}
        />
      )}
      {pasting !== null && (
        <PasteDialog
          text={pasting.text}
          returnFocusTo="terminal"
          onClose={() => {
            setPasting(null);
          }}
          onConfirm={() => {
            pasting.paste();
            setPasting(null);
          }}
        />
      )}
      {question !== null && (
        <CloseSessionDialog
          key={question.tab.terminalId}
          program={question.tab.program}
          agentName={question.tab.agentName}
          name={question.tab.name}
          place={undefined}
          facts={question.facts}
          onClose={closing.cancel}
          onConfirm={closing.confirm}
        />
      )}
    </CommandsProvider>
  );
}

export function WebCopyPage({
  copy,
  here,
  isOpened,
  railHidden,
  start,
  bar,
  places,
  held,
  sessions,
  newSessionRef,
  onAct,
  onKeep,
  notify,
}: {
  copy: CloudCopyView;
  here: WorkspaceRef;
  isOpened: boolean;
  railHidden: boolean;
  start: ReactNode;
  bar: ReactNode;
  places: WebPlaces;
  held: HeldPlace;
  sessions: Sessions;
  newSessionRef: RefObject<(() => void) | null>;
  onAct: (act: CopyAct) => void;
  onKeep: () => void;
  notify: Notify;
}) {
  const { name, workspaces } = cloudPlace(copy);
  const workspace = workspaces.find(({ key }) => key === here.workspace);
  if (workspace === undefined) return null;
  return (
    <>
      {bar ?? (
        <CloudHeader
          name={name}
          tile={copy.repository === null && <DeckTile size={14} />}
          workspace={workspace}
          copy={copy}
          railHidden={railHidden}
          frame={webFrame}
          edges={webEdges}
          lead={start}
        />
      )}
      {isOpened && copy.problem !== null && (
        <p
          role="status"
          data-testid="web-copy-problem"
          className="flex-none border-b border-line bg-side px-4 py-2 text-center text-[12px] text-fg2"
        >
          {visibleText(copy.problem)}
        </p>
      )}
      {isOpened ? (
        <CopySessions
          copy={copy}
          here={here}
          held={held}
          places={places}
          sessions={sessions}
          newSessionRef={newSessionRef}
          notify={notify}
        />
      ) : copy.step !== null && (copy.state === "making" || copy.state === "failed") ? (
        <WebCopySteps copy={copy} places={places} onAct={onAct} notify={notify} />
      ) : (
        <CloudWaiting
          copy={copy}
          onAct={onAct}
          onKeep={onKeep}
          onShowPage={undefined}
          onConnect={undefined}
        />
      )}
    </>
  );
}
