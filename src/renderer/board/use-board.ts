import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  boardKeys,
  evenBoard,
  keptBoard,
  stripWidth,
  swappedIn,
  takenOff,
  type Board,
} from "./board-layout.ts";
import { tileGap, type Size } from "./tile-layout.ts";

export interface BoardControl {
  layout: Board;
  laidOut: boolean;
  onArea: (area: Size, cell: Size) => void;
  change: (next: Board) => void;
  evenOut: () => void;
  putAllOn: () => void;
  bring: (key: string, target: string | undefined) => void;
  takeOff: (key: string) => void;
}

function roomFor(area: Size, keys: readonly string[], live: readonly string[]): Size {
  const stripStays = live.some((key) => !keys.includes(key));
  return stripStays ? { ...area, width: Math.max(0, area.width - stripWidth - tileGap) } : area;
}

export function useBoard(live: readonly string[], filter: string, shown: boolean): BoardControl {
  const [boards, setBoards] = useState<ReadonlyMap<string, Board>>(new Map());
  const kept = boards.get(filter);
  const measure = useRef<{ area: Size; cell: Size } | null>(null);
  const liveSet = useMemo(() => new Set(live), [live]);
  const layout = useMemo(
    () => (kept === undefined ? [] : keptBoard(kept, liveSet)),
    [kept, liveSet],
  );
  const latest = useRef({ layout, live, filter, shown });
  useLayoutEffect(() => {
    latest.current = { layout, live, filter, shown };
  }, [layout, live, filter, shown]);
  const setKept = useCallback((next: Board) => {
    const shown = latest.current.filter;
    setBoards((current) => new Map(current).set(shown, next));
  }, []);
  const even = useCallback(
    (keys: readonly string[]) => {
      const sized = measure.current;
      if (sized === null) return;
      setKept(evenBoard(keys, roomFor(sized.area, keys, latest.current.live), sized.cell));
    },
    [setKept],
  );
  const firstLayout = useCallback(() => {
    const sized = measure.current;
    const { live: keys, filter: shown, shown: visible } = latest.current;
    if (
      !visible ||
      sized === null ||
      keys.length === 0 ||
      sized.area.width <= 0 ||
      sized.area.height <= 0
    ) {
      return;
    }
    setBoards((current) =>
      current.has(shown)
        ? current
        : new Map(current).set(shown, evenBoard(keys, sized.area, sized.cell)),
    );
  }, []);
  const onArea = useCallback(
    (area: Size, cell: Size) => {
      measure.current = { area, cell };
      firstLayout();
    },
    [firstLayout],
  );
  useEffect(() => {
    if (shown && live.length > 0) firstLayout();
  }, [live, shown, firstLayout]);
  const change = useCallback(
    (next: Board) => {
      latest.current = { ...latest.current, layout: next };
      setKept(next);
    },
    [setKept],
  );
  const evenOut = useCallback(() => {
    even(boardKeys(latest.current.layout));
  }, [even]);
  const putAllOn = useCallback(() => {
    const on = boardKeys(latest.current.layout);
    even([...on, ...latest.current.live.filter((key) => !on.includes(key))]);
  }, [even]);
  const bring = useCallback(
    (key: string, target: string | undefined) => {
      const current = latest.current.layout;
      if (boardKeys(current).includes(key)) return;
      setKept(swappedIn(current, key, target));
    },
    [setKept],
  );
  const takeOff = useCallback(
    (key: string) => {
      setKept(takenOff(latest.current.layout, key));
    },
    [setKept],
  );
  return { layout, laidOut: kept !== undefined, onArea, change, evenOut, putAllOn, bring, takeOff };
}
