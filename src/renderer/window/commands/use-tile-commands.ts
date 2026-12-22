import { type Dispatch, type SetStateAction, useMemo } from "react";
import { tileCommand, tileName, type RepoTile } from "../../board/board-tiles.tsx";
import type { CommandSpec } from "./guarded.ts";

interface TileCommandsInput {
  tiles: readonly RepoTile[];
  tileHere: RepoTile | undefined;
  boardShown: boolean;
  filled: boolean;
  focusTile: (tile: RepoTile) => void;
  setBoardView: Dispatch<SetStateAction<{ filled: boolean } | null>>;
}

export function useTileCommands({
  tiles,
  tileHere,
  boardShown,
  filled,
  focusTile,
  setBoardView,
}: TileCommandsInput): readonly CommandSpec[] {
  return useMemo(
    () => [
      ...tiles.slice(0, 9).flatMap((tile, index) => {
        const id = tileCommand(index);
        return id === undefined
          ? []
          : [
              {
                id,
                title: `Focus ${tileName(tile, boardShown)}`,
                shortcut: { key: String(index + 1) },
                available: true,
                run: () => {
                  focusTile(tile);
                },
              },
            ];
      }),
      {
        id: "tile.fill",
        title: filled ? "Show every tile" : "Fill the centre with this tile",
        shortcut: { key: "Enter" },
        available: tileHere !== undefined && tiles.length > 1,
        run: () => {
          setBoardView((current) =>
            current === null ? null : { ...current, filled: !current.filled },
          );
        },
      },
    ],
    [tiles, tileHere, boardShown, filled, focusTile, setBoardView],
  );
}
