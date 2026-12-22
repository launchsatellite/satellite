import type { ChangedFile } from "../../shared/bridge-contract.ts";
import { byFolder } from "../../shared/folder-order.ts";
import type { KeyPress } from "../commands/shortcuts.ts";

export type ReviewStep = { unit: "file" | "change"; direction: 1 | -1 } | { unit: "note" };

const steps: Record<string, ReviewStep> = {
  KeyJ: { unit: "file", direction: 1 },
  KeyK: { unit: "file", direction: -1 },
  KeyN: { unit: "change", direction: 1 },
  KeyP: { unit: "change", direction: -1 },
  KeyC: { unit: "note" },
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
  open: string | undefined,
  focused: string | undefined,
  direction: 1 | -1,
): number {
  if (open === undefined) {
    return Math.max(
      0,
      files.findIndex(({ path }) => path === focused),
    );
  }
  const next =
    direction === 1
      ? files.findIndex(({ path }) => byFolder(path, open) > 0)
      : files.findLastIndex(({ path }) => byFolder(path, open) < 0);
  if (next !== -1) return next;
  return direction === 1 ? Math.max(0, files.length - 1) : 0;
}
