import { holdsRevealedText } from "../../shared/prompt-text.ts";

const plainName = /^[^\s"'`]+$/;
const mention = /(?<![\p{L}\p{N}/])@/u;
const fallbackName = "the base branch";

function cleanBase(base: string | null): string {
  if (base === null || holdsRevealedText(base) || !plainName.test(base) || mention.test(base)) {
    return fallbackName;
  }
  return base;
}

export function conflictRequest(base: string | null): string {
  return `Update this branch from ${cleanBase(base)} and resolve the conflicts.`;
}
