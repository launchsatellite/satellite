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
