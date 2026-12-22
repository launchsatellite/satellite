import { changesLimits, type ChangedFile } from "../../shared/bridge-contract.ts";

export interface Span {
  from: number;
  to: number;
}

export const sentenceHeight = 128;
const lineHeight = 18;
const contextLines = 8;

export function guessedHeight({ kind, added, removed }: ChangedFile): number {
  if (kind !== "text" || added === null || removed === null) return sentenceHeight;
  const lines = added + removed;
  if (lines === 0 || lines > changesLimits.sideLines) return sentenceHeight;
  return (lines + contextLines) * lineHeight;
}

export function placesOf(heights: readonly number[]): number[] {
  const tops = [0];
  for (const height of heights) tops.push((tops.at(-1) ?? 0) + height);
  return tops;
}

export function filesWithin(tops: readonly number[], top: number, bottom: number): Span {
  const count = tops.length - 1;
  const from = tops.findIndex((_, index) => index < count && (tops[index + 1] ?? 0) > top);
  if (from === -1) return { from: count, to: count };
  const past = tops.findIndex((start, index) => index > from && start >= bottom);
  return { from, to: past === -1 ? count : Math.min(past, count) };
}
