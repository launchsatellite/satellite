import { useCallback, useMemo, useState } from "react";
import { reviewLimits, type ReviewNote } from "./review-paste.ts";

export interface ReviewNotes {
  of: (place: string) => readonly ReviewNote[];
  add: (place: string, note: Omit<ReviewNote, "id">) => boolean;
  remove: (place: string, ids: readonly string[]) => void;
  forget: (matches: (place: string) => boolean) => void;
}

const none: readonly ReviewNote[] = [];

export const fullSentence = `A workspace keeps ${String(reviewLimits.notes)} notes at most. Add them to a prompt or remove some first.`;

export function useReviewNotes(): ReviewNotes {
  const [notes, setNotes] = useState<ReadonlyMap<string, readonly ReviewNote[]>>(new Map());
  const of = useCallback((place: string) => notes.get(place) ?? none, [notes]);
  const add = useCallback(
    (place: string, note: Omit<ReviewNote, "id">) => {
      const kept = notes.get(place) ?? none;
      if (kept.length >= reviewLimits.notes) return false;
      const made = {
        ...note,
        id: crypto.randomUUID(),
        text: note.text.slice(0, reviewLimits.chars),
      };
      setNotes((last) => new Map(last).set(place, [...(last.get(place) ?? none), made]));
      return true;
    },
    [notes],
  );
  const remove = useCallback((place: string, ids: readonly string[]) => {
    setNotes((last) => {
      const left = (last.get(place) ?? none).filter((note) => !ids.includes(note.id));
      const next = new Map(last);
      if (left.length === 0) next.delete(place);
      else next.set(place, left);
      return next;
    });
  }, []);
  const forget = useCallback((matches: (place: string) => boolean) => {
    setNotes((last) => {
      if (![...last.keys()].some(matches)) return last;
      return new Map([...last].filter(([place]) => !matches(place)));
    });
  }, []);
  return useMemo(() => ({ of, add, remove, forget }), [of, add, remove, forget]);
}
