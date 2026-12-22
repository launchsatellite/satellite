import { useMemo } from "react";
import type { BoardControl } from "../../board/use-board.ts";
import type { SessionTab, Sessions } from "../../sessions/use-sessions.ts";
import type { CommandSpec } from "./guarded.ts";

interface SessionCommandsInput {
  tabsHere: readonly SessionTab[];
  activeSession: string | undefined;
  askToCloseSession: (key: string) => void;
  activateSession: Sessions["activate"];
  moveSession: Sessions["move"];
  boardShown: boolean;
  bring: BoardControl["bring"];
  focusedKey: string | undefined;
}

export function useSessionCommands({
  tabsHere,
  activeSession,
  askToCloseSession,
  activateSession,
  moveSession,
  boardShown,
  bring,
  focusedKey,
}: SessionCommandsInput): readonly CommandSpec[] {
  const activeAt = tabsHere.findIndex((tab) => tab.key === activeSession);
  const neighbour = (step: number) =>
    tabsHere.length < 2 ? undefined : tabsHere.at((activeAt + step) % tabsHere.length)?.key;
  const nextSession = neighbour(1);
  const previousSession = neighbour(-1);
  const leftSession = activeAt > 0 ? tabsHere[activeAt - 1]?.key : undefined;
  const canMoveRight = activeAt !== -1 && activeAt < tabsHere.length - 1;
  const pastRightSession = canMoveRight ? (tabsHere[activeAt + 2]?.key ?? null) : undefined;
  return useMemo(
    () => [
      {
        id: "session.close",
        title: "Close this session",
        available: activeSession !== undefined,
        run: () => {
          if (activeSession !== undefined) askToCloseSession(activeSession);
        },
      },
      {
        id: "session.next",
        title: "Go to the next session",
        available: nextSession !== undefined,
        run: () => {
          if (nextSession === undefined) return;
          if (boardShown) bring(nextSession, focusedKey);
          activateSession(nextSession);
        },
      },
      {
        id: "session.previous",
        title: "Go to the previous session",
        available: previousSession !== undefined,
        run: () => {
          if (previousSession === undefined) return;
          if (boardShown) bring(previousSession, focusedKey);
          activateSession(previousSession);
        },
      },
      {
        id: "session.left",
        title: "Move this session left",
        available: leftSession !== undefined,
        run: () => {
          if (activeSession !== undefined && leftSession !== undefined) {
            moveSession(activeSession, leftSession);
          }
        },
      },
      {
        id: "session.right",
        title: "Move this session right",
        available: pastRightSession !== undefined,
        run: () => {
          if (activeSession !== undefined && pastRightSession !== undefined) {
            moveSession(activeSession, pastRightSession);
          }
        },
      },
    ],
    [
      activeSession,
      nextSession,
      previousSession,
      leftSession,
      pastRightSession,
      askToCloseSession,
      activateSession,
      moveSession,
      boardShown,
      bring,
      focusedKey,
    ],
  );
}
