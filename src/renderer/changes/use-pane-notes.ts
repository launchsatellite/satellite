import { useEffect, useMemo, useState } from "react";
import type { ChangesView, WorkspaceRef } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { promptSession } from "../sessions/focus-session.ts";
import type { SessionTab, Sessions } from "../sessions/use-sessions.ts";
import type { Notify } from "../ui/toast.tsx";
import type { PaneNotes } from "./diff-pane.tsx";
import { noteChanged, noteVersion, type NoteLists } from "./note-changes.ts";
import { reviewPaste, type NotesFolder, type ReviewNote } from "./review-paste.ts";
import type { NotesTarget } from "./review-tray.tsx";
import { workspacePlace } from "./use-changes.ts";
import { fullSentence, type ReviewNotes } from "./use-review-notes.ts";

interface PaneNotesInput {
  notes: ReviewNotes;
  here: WorkspaceRef | null;
  sessions: Sessions;
  lists: NoteLists;
  front: boolean;
  folderOf: (ref: WorkspaceRef) => NotesFolder | null;
  labelOf: (ref: WorkspaceRef) => string | null;
  onShow: (tab: SessionTab) => void;
  onOpen: (view: ChangesView, path: string) => void;
  notify: Notify;
}

const noNotes: readonly ReviewNote[] = [];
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
  lists,
  front,
  folderOf,
  labelOf,
  onShow,
  onOpen,
  notify,
}: PaneNotesInput): PaneNotes {
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const place = here === null ? null : workspacePlace(here);
  const list = place === null ? noNotes : notes.of(place);
  const projectId = here?.projectId;
  const workspace = here?.workspace;
  const { branch, uncommitted } = lists;
  const { check } = notes;
  useEffect(() => {
    if (!front || place === null || projectId === undefined || workspace === undefined) return;
    let stopped = false;
    const read = async (path: string) => {
      const answer = await invoke("files.read", {
        workspace: { projectId, workspace },
        path,
        known: null,
      });
      return answer.ok ? answer.value : undefined;
    };
    const checkNotes = async () => {
      for (const note of list) {
        const version = noteVersion(note, { branch, uncommitted });
        if (version === undefined || version === note.checked) continue;
        const changed = await noteChanged(note, version, read);
        if (stopped) return;
        if (changed !== undefined) check(place, note.id, version, changed);
      }
    };
    void checkNotes();
    return () => {
      stopped = true;
    };
  }, [front, place, projectId, workspace, list, branch, uncommitted, check]);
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
      notes.hand(place);
    },
    handed: place !== null && notes.handedOf(place),
    onBringBack: () => {
      if (place !== null) notes.bringBack(place);
    },
    onDismiss: () => {
      if (place !== null) notes.dismiss(place);
    },
    onRemove: (id) => {
      if (place !== null) notes.remove(place, id);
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
