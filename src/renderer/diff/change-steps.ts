export interface SideChange {
  start: number;
  end: number;
}

export interface ChangeStep {
  index: number;
  count: number;
  line: number;
}

export function changeAnchors(changes: readonly SideChange[], lastLine: number): number[] {
  const anchors: number[] = [];
  for (const { start, end } of changes) {
    const line = Math.max(1, Math.min(end === 0 ? start + 1 : start, lastLine));
    anchors.push(Math.max(line, (anchors.at(-1) ?? 0) + 1));
  }
  return anchors;
}

export function stepChange(
  anchors: readonly number[],
  line: number,
  direction: 1 | -1,
): ChangeStep | null {
  const count = anchors.length;
  if (count === 0) return null;
  const ahead = anchors.findIndex((anchor) => anchor > line);
  const behind = anchors.findLastIndex((anchor) => anchor < line);
  const index = direction === 1 ? (ahead === -1 ? count - 1 : ahead) : behind === -1 ? 0 : behind;
  return { index, count, line: anchors[index] ?? 1 };
}
