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
  open: { path: string; index: number } | undefined,
  focused: string | undefined,
  direction: 1 | -1,
): number {
  if (open === undefined)
    return Math.max(
      0,
      files.findIndex(({ path }) => path === focused),
    );
  const found = files.findIndex(({ path }) => path === open.path);
  const gone = direction === 1 ? open.index : open.index - 1;
  const target = found === -1 ? gone : found + direction;
  return Math.max(0, Math.min(target, files.length - 1));
}
