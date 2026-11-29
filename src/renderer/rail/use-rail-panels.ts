import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { PanelId } from "./rail-panels.ts";

type Picked = ReadonlyMap<PanelId, boolean>;

interface Kept {
  start: ReadonlySet<PanelId> | undefined;
  picked: Picked;
}
export interface AskedPanel {
  place: string;
  id: PanelId;
  focus: boolean;
}
export interface RailPanels {
  settled: boolean;
  settle: (start: ReadonlySet<PanelId>) => void;
  isOpen: (id: PanelId) => boolean;
  toggle: (id: PanelId) => void;
  show: (asked: AskedPanel) => void;
  asked: AskedPanel | null;
  scrollOf: (place: string) => number;
  keepScroll: (place: string, top: number) => void;
}

const untouched: Kept = { start: undefined, picked: new Map() };

export function useRailPanels(
  place: string | null,
  isListed: (place: string) => boolean,
): RailPanels {
  const [kept, setKept] = useState<ReadonlyMap<string, Kept>>(new Map());
  const [asked, setAsked] = useState<AskedPanel | null>(null);
  const scrolls = useRef(new Map<string, number>());
  const [listed, setListed] = useState(() => isListed);
  if (listed !== isListed) {
    setListed(() => isListed);
    if ([...kept.keys()].some((known) => !isListed(known))) {
      setKept(new Map([...kept].filter(([known]) => isListed(known))));
    }
  }
  useLayoutEffect(() => {
    for (const known of scrolls.current.keys()) {
      if (!isListed(known)) scrolls.current.delete(known);
    }
  }, [isListed]);
  const here = place === null ? untouched : (kept.get(place) ?? untouched);
  const isOpen = (id: PanelId) => here.picked.get(id) ?? here.start?.has(id) ?? id === "files";

  const pick = useCallback((at: string, id: PanelId, open: boolean) => {
    setKept((current) => {
      const before = current.get(at) ?? untouched;
      const picked = new Map(before.picked).set(id, open);
      return new Map(current).set(at, { ...before, picked });
    });
  }, []);
  const show = useCallback(
    (next: AskedPanel) => {
      pick(next.place, next.id, true);
      setAsked(next);
    },
    [pick],
  );
  const keepScroll = useCallback(
    (at: string, top: number) => {
      if (isListed(at)) scrolls.current.set(at, top);
    },
    [isListed],
  );
  const scrollOf = useCallback((at: string) => scrolls.current.get(at) ?? 0, []);
  return {
    settled: here.start !== undefined,
    settle: (start) => {
      if (place === null) return;
      setKept((current) => {
        return new Map(current).set(place, { ...(current.get(place) ?? untouched), start });
      });
    },
    isOpen,
    toggle: (id) => {
      if (place !== null) pick(place, id, !isOpen(id));
    },
    show,
    asked,
    scrollOf,
    keepScroll,
  };
}
