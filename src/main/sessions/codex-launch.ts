import { firstMessage as firstMessageSchema } from "../../shared/bridge-contract.ts";

export type CodexStart = { kind: "new"; firstMessage?: string | undefined } | { kind: "resume" };

const ownSession = ["--no-daemon", "-c", 'tui.terminal_title=["thread-name"]'];

export function codexArgs(start: CodexStart): string[] {
  if (start.kind === "resume") return [...ownSession, "resume"];
  if (start.firstMessage === undefined) return [...ownSession];
  if (!firstMessageSchema.safeParse(start.firstMessage).success) {
    throw new Error("Codex's first message must hold two words and no NUL");
  }
  return [...ownSession, "--", start.firstMessage];
}
