import type { ChangedFile } from "../../shared/bridge-contract.ts";
import type { KeyPress } from "../commands/shortcuts.ts";

export interface ReviewStep {
  unit: "file" | "change";
  direction: 1 | -1;
}

const steps: Record<string, ReviewStep> = {
  KeyJ: { unit: "file", direction: 1 },
  KeyK: { unit: "file", direction: -1 },
  KeyN: { unit: "change", direction: 1 },
  KeyP: { unit: "change", direction: -1 },
};
const latinLetter = /^[a-z]$/i;

export function reviewStep(press: KeyPress): ReviewStep | undefined {
  if (press.isComposing || press.metaKey || press.ctrlKey || press.altKey || press.shiftKey) {
    return undefined;
  }
  const code = latinLetter.test(press.key) ? `Key${press.key.toUpperCase()}` : press.code;
  return /^\p{L}$/u.test(press.key) ? steps[code] : undefined;
}

export function fileAfter(
  files: readonly Pick<ChangedFile, "path">[],
  open: { path: string; around: readonly Pick<ChangedFile, "path">[] } | undefined,
  focused: string | undefined,
  direction: 1 | -1,
): number {
  const from = open?.path ?? focused;
  const found = files.findIndex(({ path }) => path === from);
  if (open === undefined) return Math.max(0, found);
  const last = Math.max(0, files.length - 1);
  if (found !== -1) return Math.max(0, Math.min(found + direction, last));
  const at = open.around.findIndex(({ path }) => path === open.path);
  if (at === -1) return 0;
  const left = new Map(files.map(({ path }, index) => [path, index]));
  for (let next = at + direction; ; next += direction) {
    const neighbour = open.around[next];
    if (neighbour === undefined) return direction === 1 ? last : 0;
    const index = left.get(neighbour.path);
    if (index !== undefined) return index;
  }
}
