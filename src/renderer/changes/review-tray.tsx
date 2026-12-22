import { Menu } from "@base-ui/react/menu";
import { useEffect, useId, useRef, useState } from "react";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { MenuItem, menuLook } from "../ui/menu.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { changedSentence, linesWords, reviewLimits, type ReviewNote } from "./review-paste.ts";

export type NoteDraft = Omit<ReviewNote, "id" | "text">;
export interface NotesTarget {
  terminalId: string;
  label: string;
}
interface ReviewTrayProps {
  notes: readonly ReviewNote[];
  draft: NoteDraft | null;
  asked: number;
  words: () => string;
  onWords: (words: string) => void;
  targets: readonly NotesTarget[];
  chosen: NotesTarget | undefined;
  onSave: (text: string) => void;
  onCancel: () => void;
  handed: boolean;
  onBringBack: () => void;
  onDismiss: () => void;
  onRemove: (id: string) => void;
  onPick: (note: ReviewNote) => void;
  onChoose: (target: NotesTarget) => void;
  onAdd: () => void;
}

const noTargetSentence =
  "Start Claude Code, Codex or Grok Build here to add the notes to its prompt.";

function longSentence(length: number): string {
  return `This note has ${String(length)} characters and a note holds up to ${String(reviewLimits.chars)}. Shorten it or split it in two.`;
}

function countWords(count: number): string {
  return count === 1 ? "1 note" : `${String(count)} notes`;
}

function NotePlace({ note }: { note: NoteDraft }) {
  return (
    <span dir="ltr" className="flex max-w-full min-w-0 font-mono text-fg2 [unicode-bidi:isolate]">
      <span className="min-w-0 truncate">
        <VisibleName text={note.path} />
      </span>
      <span data-testid="note-lines" className="flex-none">
        , {linesWords(note)}
        {note.side === "original" && ", before"}
      </span>
    </span>
  );
}

function NoteBox({
  draft,
  asked,
  words,
  onWords,
  onSave,
  onCancel,
}: Pick<ReviewTrayProps, "asked" | "words" | "onWords" | "onSave" | "onCancel"> & {
  draft: NoteDraft;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(words);
  useEffect(() => {
    if (asked > 0) box.current?.focus();
  }, [asked]);
  const problemId = useId();
  const kept = text.trim();
  const problem = kept.length > reviewLimits.chars ? longSentence(kept.length) : null;
  const ready = kept !== "" && problem === null;
  const save = () => {
    if (ready) onSave(kept);
  };
  return (
    <div
      data-testid="note-box"
      className="flex min-h-0 flex-col gap-2 border-b border-line px-4 py-3"
    >
      <p className="flex min-w-0 text-[12px] text-dim">
        <span className="flex-none">Note on&nbsp;</span>
        <NotePlace note={draft} />
      </p>
      <textarea
        ref={box}
        data-testid="note-text"
        aria-label="Your note to the agent"
        rows={3}
        aria-invalid={problem !== null}
        aria-describedby={problem === null ? undefined : problemId}
        value={text}
        placeholder="What should the agent look at here?"
        onChange={(event) => {
          setText(event.target.value);
          onWords(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        className="min-h-[60px] resize-y rounded-[6px] border border-ctl bg-bg px-2 py-1.5 text-[13px] text-fg outline-none placeholder:text-fg/60 focus-visible:border-accent"
      />
      {problem !== null && (
        <p
          id={problemId}
          role="alert"
          data-testid="note-problem"
          className="flex-none text-[12px] text-danger"
        >
          {problem}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="small" testId="note-cancel" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="small" testId="note-save" disabled={!ready} onClick={save}>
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
  asked,
  words,
  onWords,
  targets,
  chosen,
  onSave,
  onCancel,
  handed,
  onBringBack,
  onDismiss,
  onRemove,
  onPick,
  onChoose,
  onAdd,
}: ReviewTrayProps) {
  if (draft === null && notes.length === 0 && !handed) return null;
  return (
    <section
      data-testid="review-tray"
      aria-label="Review notes"
      className="flex max-h-[45%] flex-none flex-col border-t border-line bg-side"
    >
      {draft !== null && (
        <NoteBox
          draft={draft}
          asked={asked}
          words={words}
          onWords={onWords}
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
                  <span className="flex max-w-full text-[12px]">
                    <NotePlace note={note} />
                  </span>
                  <span className="max-w-full text-[13px] whitespace-pre-wrap text-fg [overflow-wrap:anywhere]">
                    {note.text}
                  </span>
                  {note.changed && (
                    <span data-testid="note-changed" className="text-[12px] text-dim">
                      {changedSentence}
                    </span>
                  )}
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
      {notes.length === 0 && handed && (
        <div
          data-testid="notes-handed"
          className="flex h-11 flex-none items-center gap-2 px-4 text-[13px] font-semibold text-fg"
        >
          <span className="flex-1">Notes added</span>
          <Button variant="ghost" size="small" testId="notes-bring-back" onClick={onBringBack}>
            Bring back
          </Button>
          <Button
            variant="ghost"
            size="small"
            icon="close"
            label="Dismiss"
            testId="notes-dismiss"
            onClick={onDismiss}
          />
        </div>
      )}
    </section>
  );
}
