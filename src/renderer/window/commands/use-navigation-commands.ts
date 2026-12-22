import { type Dispatch, type SetStateAction, useMemo } from "react";
import type { ProjectView } from "../../../shared/bridge-contract.ts";
import type { AgentsView } from "../../board/board-tiles.tsx";
import { workspacePlace } from "../../changes/use-changes.ts";
import type { InboxTarget } from "../../inbox/inbox.ts";
import type { PaletteMode } from "../../palette/palette.tsx";
import type { Shown } from "../shown.ts";
import type { CommandSpec } from "./guarded.ts";

interface NavigationCommandsInput {
  nextNeed: InboxTarget | undefined;
  unopened: readonly InboxTarget[];
  setWentToDone: (place: string | null) => void;
  openFromInbox: (target: InboxTarget) => void;
  page: Shown | null;
  setPage: Dispatch<SetStateAction<Shown | null>>;
  boardShown: boolean;
  setBoardView: (view: null) => void;
  agentsView: AgentsView;
  showAgents: (view: AgentsView) => void;
  closeAgents: () => void;
  setChecking: (on: boolean) => void;
  selectedProject: ProjectView | undefined;
  deckHere: boolean;
  showProjectAgents: (projectId: string) => void;
  canEvenOut: boolean;
  evenOut: () => void;
  setPalette: Dispatch<SetStateAction<PaletteMode | null>>;
}

export function useNavigationCommands({
  nextNeed,
  unopened,
  setWentToDone,
  openFromInbox,
  page,
  setPage,
  boardShown,
  setBoardView,
  agentsView,
  showAgents,
  closeAgents,
  setChecking,
  selectedProject,
  deckHere,
  showProjectAgents,
  canEvenOut,
  evenOut,
  setPalette,
}: NavigationCommandsInput): readonly CommandSpec[] {
  return useMemo(
    () => [
      {
        id: "inbox.next",
        title: "Go to what needs you",
        shortcut: { key: "j" },
        available: nextNeed !== undefined,
        run: () => {
          if (nextNeed === undefined) return;
          setWentToDone(unopened.includes(nextNeed) ? workspacePlace(nextNeed.workspace) : null);
          openFromInbox(nextNeed);
        },
      },
      {
        id: "agents.show",
        title: "Show every agent",
        shortcut: { key: "g" },
        available: true,
        run: () => {
          setPalette(null);
          if (page?.kind === "agents" || boardShown) {
            closeAgents();
            return;
          }
          showAgents(agentsView);
        },
      },
      {
        id: "inbox.show",
        title: "Show Inbox",
        available: true,
        run: () => {
          setPalette(null);
          setChecking(false);
          setBoardView(null);
          setPage((shown) => (shown?.kind === "inbox" ? null : { kind: "inbox" }));
        },
      },
      {
        id: "project.agents",
        title: "Show its agents",
        available: selectedProject !== undefined && !deckHere,
        run: () => {
          if (selectedProject !== undefined) showProjectAgents(selectedProject.id);
        },
      },
      {
        id: "board.even-out",
        title: "Even out the board",
        available: canEvenOut,
        run: evenOut,
      },
      {
        id: "palette.switcher",
        title: "Go to a workspace",
        shortcut: { key: "p" },
        available: true,
        run: () => {
          setPalette((open) => (open === "switcher" ? null : "switcher"));
        },
      },
    ],
    [
      nextNeed,
      unopened,
      setWentToDone,
      openFromInbox,
      page,
      setPage,
      boardShown,
      setBoardView,
      agentsView,
      showAgents,
      closeAgents,
      setChecking,
      selectedProject,
      deckHere,
      showProjectAgents,
      canEvenOut,
      evenOut,
      setPalette,
    ],
  );
}
