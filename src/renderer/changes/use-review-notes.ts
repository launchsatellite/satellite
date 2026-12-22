import { useCallback, useMemo, useRef, useState } from "react";
import { reviewLimits, type ReviewNote } from "./review-paste.ts";
import type { NoteDraft } from "./review-tray.tsx";

export interface ReviewNotes {
  of: (place: string) => readonly ReviewNote[];
  add: (place: string, note: Omit<ReviewNote, "id">) => boolean;
  remove: (place: string, ids: readonly string[]) => void;
  draftOf: (place: string) => NoteDraft | null;
  setDraft: (place: string, draft: NoteDraft | null) => void;
  wordsOf: (place: string) => string;
  setWords: (place: string, words: string) => void;
  forget: (matches: (place: string) => boolean) => void;
}

const none: readonly ReviewNote[] = [];

function without<Value>(
  kept: ReadonlyMap<string, Value>,
  matches: (place: string) => boolean,
): ReadonlyMap<string, Value> {
  if (![...kept.keys()].some(matches)) return kept;
  return new Map([...kept].filter(([place]) => !matches(place)));
}

export const fullSentence = `A workspace keeps ${String(reviewLimits.notes)} notes at most. Add them to a prompt or remove some first.`;

export function useReviewNotes(): ReviewNotes {
  const [notes, setNotes] = useState<ReadonlyMap<string, readonly ReviewNote[]>>(new Map());
  const [drafts, setDrafts] = useState<ReadonlyMap<string, NoteDraft>>(new Map());
  const words = useRef(new Map<string, string>());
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
  const draftOf = useCallback((place: string) => drafts.get(place) ?? null, [drafts]);
  const setDraft = useCallback((place: string, draft: NoteDraft | null) => {
    if (draft === null) words.current.delete(place);
    setDrafts((last) =>
      draft === null ? without(last, (one) => one === place) : new Map(last).set(place, draft),
    );
  }, []);
  const wordsOf = useCallback((place: string) => words.current.get(place) ?? "", []);
  const setWords = useCallback((place: string, typed: string) => {
    words.current.set(place, typed);
  }, []);
  const forget = useCallback((matches: (place: string) => boolean) => {
    setNotes((last) => without(last, matches));
    setDrafts((last) => without(last, matches));
    for (const place of words.current.keys()) if (matches(place)) words.current.delete(place);
  }, []);
  return useMemo(
    () => ({ of, add, remove, draftOf, setDraft, wordsOf, setWords, forget }),
    [of, add, remove, draftOf, setDraft, wordsOf, setWords, forget],
  );
}
