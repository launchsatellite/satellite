import { Menu } from "@base-ui/react/menu";
import { useRef, useState } from "react";
import { visibleText } from "../../shared/visible-text.ts";
import type { NoteLines } from "../diff/read-only-editor.tsx";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { MenuItem, menuLook } from "../ui/menu.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { noteLabel, reviewLimits, type ReviewNote } from "./review-paste.ts";

export interface NoteDraft extends NoteLines {
  path: string;
}
export interface NotesTarget {
  terminalId: string;
  label: string;
}
interface ReviewTrayProps {
  notes: readonly ReviewNote[];
  draft: NoteDraft | null;
  targets: readonly NotesTarget[];
  chosen: NotesTarget | undefined;
  onSave: (text: string) => void;
  onCancel: () => void;
  onRemove: (id: string) => void;
  onPick: (note: ReviewNote) => void;
  onChoose: (target: NotesTarget) => void;
  onAdd: () => void;
}

const noTargetSentence =
  "Start Claude Code, Codex or Grok Build here to add the notes to its prompt.";

function countWords(count: number): string {
  return count === 1 ? "1 note" : `${String(count)} notes`;
}

function NoteBox({
  draft,
  onSave,
  onCancel,
}: {
  draft: NoteDraft;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const kept = text.trim();
  const save = () => {
    if (kept !== "") onSave(kept);
  };
  return (
    <div data-testid="note-box" className="flex flex-col gap-2 border-b border-line px-4 py-3">
      <p className="flex min-w-0 text-[12px] text-dim">
        <span className="flex-none">Note on&nbsp;</span>
        <span dir="ltr" className="min-w-0 truncate font-mono text-fg2 [unicode-bidi:isolate]">
          <VisibleName text={noteLabel(draft)} />
        </span>
      </p>
      <textarea
        data-testid="note-text"
        aria-label="Your note to the agent"
        autoFocus
        rows={3}
        maxLength={reviewLimits.chars}
        value={text}
        placeholder="What should the agent look at here?"
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        className="min-h-[60px] resize-y rounded-[6px] border border-ctl bg-bg px-2 py-1.5 text-[13px] text-fg outline-none placeholder:text-dim focus-visible:border-accent"
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="small" testId="note-cancel" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="small" testId="note-save" disabled={kept === ""} onClick={save}>
          Add note
        </Button>
      </div>
    </div>
  );
}

function TargetMenu({
  targets,
  chosen,
  onChoose,
}: {
  targets: readonly NotesTarget[];
  chosen: NotesTarget | undefined;
  onChoose: (target: NotesTarget) => void;
}) {
  const picked = useRef<NotesTarget>(undefined);
  return (
    <Menu.Root
      modal={false}
      onOpenChangeComplete={(open) => {
        if (open || picked.current === undefined) return;
        const target = picked.current;
        picked.current = undefined;
        onChoose(target);
      }}
    >
      <Menu.Trigger
        data-testid="notes-target"
        aria-label="Choose the session"
        className="inline-flex h-6 w-5 flex-none items-center justify-center rounded-[6px] rounded-l-[3px] bg-pri-bg text-pri-fg hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-popup-open:brightness-110"
      >
        <Icon name="chevron-down" />
      </Menu.Trigger>
      <Menu.Portal data-popup="">
        <Menu.Positioner
          side="top"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="z-[60] outline-none"
        >
          <Menu.Popup
            data-testid="notes-target-items"
            className={`${menuLook} max-h-(--available-height) overflow-y-auto`}
          >
            {targets.map((target) => (
              <MenuItem
                key={target.terminalId}
                icon={target.terminalId === chosen?.terminalId ? "check" : undefined}
                label={visibleText(target.label)}
                note={target.terminalId === chosen?.terminalId ? "selected" : undefined}
                testId={`notes-target-${target.terminalId}`}
                onClick={() => {
                  picked.current = target;
                }}
              />
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function ReviewTray({
  notes,
  draft,
  targets,
  chosen,
  onSave,
  onCancel,
  onRemove,
  onPick,
  onChoose,
  onAdd,
}: ReviewTrayProps) {
  if (draft === null && notes.length === 0) return null;
  return (
    <section
      data-testid="review-tray"
      aria-label="Review notes"
      className="flex max-h-[45%] flex-none flex-col border-t border-line bg-side"
    >
      {draft !== null && (
        <NoteBox
          key={`${draft.path}\u0000${draft.side}\u0000${String(draft.start)}`}
          draft={draft}
          onSave={onSave}
          onCancel={onCancel}
        />
      )}
      {notes.length > 0 && (
        <>
          <ol data-testid="notes-list" className="min-h-0 flex-1 overflow-y-auto py-1">
            {notes.map((note) => (
              <li key={note.id} className="group flex items-start gap-2 px-4 py-1.5 hover:bg-hover">
                <button
                  type="button"
                  data-testid="note-row"
                  className="flex min-w-0 flex-1 flex-col items-start text-left outline-none focus-visible:outline-2 focus-visible:outline-accent"
                  onClick={() => {
                    onPick(note);
                  }}
                >
                  <span
                    dir="ltr"
                    className="max-w-full truncate font-mono text-[12px] text-fg2 [unicode-bidi:isolate]"
                  >
                    <VisibleName text={noteLabel(note)} />
                  </span>
                  <span className="max-w-full text-[13px] whitespace-pre-wrap text-fg [overflow-wrap:anywhere]">
                    {note.text}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="small"
                  icon="close"
                  label="Remove this note"
                  testId="note-remove"
                  onClick={() => {
                    onRemove(note.id);
                  }}
                />
              </li>
            ))}
          </ol>
          <div className="flex h-11 flex-none items-center gap-3 border-t border-line px-4">
            <span data-testid="notes-count" className="text-[13px] font-semibold text-fg">
              {countWords(notes.length)}
            </span>
            <span className="min-w-0 flex-1 truncate text-[12px] text-dim">
              {chosen === undefined
                ? noTargetSentence
                : "Nothing is sent until you press Enter there."}
            </span>
            {chosen !== undefined && (
              <span className="inline-flex flex-none items-center gap-0.5">
                <Button
                  size="small"
                  testId="notes-add"
                  className={targets.length > 1 ? "rounded-r-[3px]" : undefined}
                  onClick={onAdd}
                >
                  <span className="max-w-[28ch] truncate">
                    Add to {visibleText(chosen.label)}'s prompt
                  </span>
                </Button>
                {targets.length > 1 && (
                  <TargetMenu targets={targets} chosen={chosen} onChoose={onChoose} />
                )}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
