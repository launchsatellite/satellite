import { useMemo, useState } from "react";
import type { ChangesView, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { promptSession } from "../sessions/focus-session.ts";
import type { SessionTab, Sessions } from "../sessions/use-sessions.ts";
import type { Notify } from "../ui/toast.tsx";
import type { PaneNotes } from "./diff-pane.tsx";
import { reviewPaste, type NotesFolder } from "./review-paste.ts";
import type { NotesTarget } from "./review-tray.tsx";
import { workspacePlace } from "./use-changes.ts";
import { fullSentence, type ReviewNotes } from "./use-review-notes.ts";

interface PaneNotesInput {
  notes: ReviewNotes;
  here: WorkspaceRef | null;
  sessions: Sessions;
  folderOf: (ref: WorkspaceRef) => NotesFolder | null;
  labelOf: (ref: WorkspaceRef) => string | null;
  onShow: (tab: SessionTab) => void;
  onOpen: (view: ChangesView, path: string) => void;
  notify: Notify;
}

const takesNotes = new Set(["claude", "codex", "grok"]);
const notOpenSentence =
  "That session isn't open right now, so nothing was added. Your notes are still here.";

function unreadySentence(name: string): string {
  return `${name} isn't ready for the notes yet. Add them again once its prompt shows.`;
}

function sameWorkspace(one: WorkspaceRef, other: WorkspaceRef): boolean {
  return one.projectId === other.projectId && one.workspace === other.workspace;
}

function eligible(tab: SessionTab): boolean {
  return takesNotes.has(tab.program) && tab.ending === null;
}

export function usePaneNotes({
  notes,
  here,
  sessions,
  folderOf,
  labelOf,
  onShow,
  onOpen,
  notify,
}: PaneNotesInput): PaneNotes {
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const place = here === null ? null : workspacePlace(here);
  const list = place === null ? [] : notes.of(place);
  const tabs = useMemo(() => {
    if (here === null) return [];
    const own = sessions.agentsOf(here).filter(eligible);
    const lead = sessions.workIn(here)?.tab;
    const away =
      lead !== undefined && eligible(lead) && !sameWorkspace(lead.workspace, here) ? [lead] : [];
    return [...own, ...away];
  }, [here, sessions]);
  const targets = useMemo<NotesTarget[]>(
    () =>
      tabs.map((tab) => {
        const away = here !== null && !sameWorkspace(tab.workspace, here);
        const where = away ? labelOf(tab.workspace) : null;
        return {
          terminalId: tab.terminalId,
          label: where === null ? tab.name : `${tab.name} in ${where}`,
        };
      }),
    [tabs, here, labelOf],
  );
  const activeKey = here === null ? undefined : sessions.activeAgentOf(here);
  const pickedId = place === null ? undefined : picked.get(place);
  const chosen =
    targets.find((target) => target.terminalId === pickedId) ??
    targets.find(
      (target) => tabs.find((tab) => tab.key === activeKey)?.terminalId === target.terminalId,
    ) ??
    targets[0];
  return {
    list,
    draft: place === null ? null : notes.draftOf(place),
    onDraft: (draft) => {
      if (place !== null) notes.setDraft(place, draft);
    },
    words: () => (place === null ? "" : notes.wordsOf(place)),
    onWords: (words) => {
      if (place !== null) notes.setWords(place, words);
    },
    targets,
    chosen,
    onChoose: (target) => {
      if (place !== null) setPicked((last) => new Map(last).set(place, target.terminalId));
    },
    onAdd: () => {
      const tab = tabs.find((one) => one.terminalId === chosen?.terminalId);
      if (here === null || place === null || tab === undefined || list.length === 0) return;
      if (tab.status === "needs-you") {
        notify(`Answer ${tab.name} first, then add the notes again.`, "error");
        return;
      }
      const folder = sameWorkspace(tab.workspace, here) ? null : folderOf(here);
      const answer = promptSession(tab.terminalId, reviewPaste(list, folder));
      if (answer !== "taken") {
        notify(answer === "closed" ? notOpenSentence : unreadySentence(tab.name), "error");
        return;
      }
      onShow(tab);
      notes.remove(
        place,
        list.map((note) => note.id),
      );
    },
    onRemove: (id) => {
      if (place !== null) notes.remove(place, [id]);
    },
    onKeep: (note) => {
      if (place === null) return false;
      const kept = notes.add(place, note);
      if (!kept) notify(fullSentence, "error");
      return kept;
    },
    onOpen: (note) => {
      onOpen(note.view, note.file);
    },
    say: (sentence) => {
      notify(sentence, "error");
    },
  };
}
