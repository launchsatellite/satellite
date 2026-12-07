import { firstMessage as firstMessageSchema } from "../../shared/bridge-contract.ts";

const ownSession = ["--no-leader"];

export function grokArgs(firstMessage: string | undefined): string[] {
  if (firstMessage === undefined) return [...ownSession];
  if (!firstMessageSchema.safeParse(firstMessage).success) {
    throw new Error("Grok Build's first message must hold two words and no NUL");
  }
  return [...ownSession, "--", firstMessage];
}
