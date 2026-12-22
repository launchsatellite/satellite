import type { AgentKey } from "../../shared/bridge-contract.ts";

export interface RequestDraft {
  request: string;
  name: string | null;
  start: string;
  agent: AgentKey | null;
}

export const defaultStart = "default";
const emptyDraft: RequestDraft = { request: "", name: null, start: defaultStart, agent: null };
const drafts = new Map<string, RequestDraft>();

function withName(draft: RequestDraft): RequestDraft {
  return draft.name === "" ? { ...draft, name: null } : draft;
}

export function recallDraft(projectId: string): RequestDraft {
  return drafts.get(projectId) ?? emptyDraft;
}

export function keepDraft(projectId: string, draft: RequestDraft): void {
  drafts.set(projectId, withName(draft));
}

export function forgetDraft(projectId: string): void {
  drafts.delete(projectId);
}

export function moveDraft(
  leaving: RequestDraft,
  waiting: RequestDraft,
): { left: RequestDraft; moved: RequestDraft } {
  if (waiting.request.trim() !== "") return { left: leaving, moved: waiting };
  const { request, name, start, agent } = withName(leaving);
  return {
    left: { ...emptyDraft, start },
    moved: {
      request,
      name: name ?? waiting.name,
      start: waiting.start,
      agent: agent ?? waiting.agent,
    },
  };
}
