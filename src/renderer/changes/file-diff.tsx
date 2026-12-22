import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import type {
  ChangedFile,
  ChangeLetter,
  ChangesView,
  FileSides,
  WorkspaceRef,
} from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import type { EditorFlow } from "../diff/editor-flow.ts";
import type { DiffHandle, DiffSide, NoteLines } from "../diff/read-only-editor.tsx";
import { diffLabels, openingSentence, sideSentence } from "./change-words.ts";
import { Sentence } from "./changes-sentence.tsx";
import { sentenceHeight } from "./stack-places.ts";
import { pollDelay } from "../ui/refresh-schedule.ts";
import { changesPlace, fileVersion, sameDiff, type ListedChanges } from "./use-changes.ts";

export interface ShownText {
  view: ChangesView;
  path: string;
  letter: ChangeLetter;
  current: boolean;
  stamp: string;
  text: Record<DiffSide, string> | null;
}

interface FileDiffProps {
  workspace: WorkspaceRef;
  view: ChangesView;
  file: ChangedFile;
  inline: boolean;
  front: boolean;
  askable: boolean;
  onAnswer: ListedChanges["onAnswer"];
  waiting: string | null;
  noted: readonly NoteLines[];
  handle: Ref<DiffHandle> | undefined;
  onMoved: () => void;
  onShown: (shown: ShownText | null) => void;
  onSeen: (file: ChangedFile, shown: FileSides["kind"]) => void;
  flow?: EditorFlow | undefined;
}

interface Answer {
  key: string;
  file: ChangedFile;
  sides: FileSides | null;
  failure: string | null;
}

const editors = () =>
  Promise.all([import("../diff/diff-view.tsx"), import("../diff/side-view.tsx")]);
const DiffView = lazy(() => editors().then(([module]) => ({ default: module.DiffView })));
const SideView = lazy(() => editors().then(([, module]) => ({ default: module.SideView })));
const cachedAnswers = 8;
const editorFailedSentence =
  "Satellite couldn't load the diff viewer, so there is no diff to show.";
const cachedChars = 8_388_608;
let turn: Promise<unknown> = Promise.resolve();
const answers = new Map<string, { sides: FileSides; chars: number }>();

function inTurn<T>(isWanted: () => boolean, ask: () => Promise<T>): Promise<T | undefined> {
  const asked = turn.then(() => (isWanted() ? ask() : undefined));
  turn = asked.catch(() => undefined);
  return asked;
}

function passing(answer: Answer): boolean {
  return answer.sides === null || answer.sides.kind === "changing" || answer.sides.kind === "hung";
}

function sidesChars(sides: FileSides): number {
  return sides.kind === "text" ? sides.original.length + sides.modified.length : 0;
}

function remember(key: string, sides: FileSides): void {
  answers.delete(key);
  answers.set(key, { sides, chars: sidesChars(sides) });
  let total = [...answers.values()].reduce((sum, kept) => sum + kept.chars, 0);
  for (const [oldest, kept] of answers) {
    if (answers.size <= 1 || (answers.size <= cachedAnswers && total <= cachedChars)) break;
    answers.delete(oldest);
    total -= kept.chars;
  }
}

function recalled(key: string): FileSides | undefined {
  const kept = answers.get(key);
  if (kept === undefined) return undefined;
  answers.delete(key);
  answers.set(key, kept);
  return kept.sides;
}

function peeked(key: string): FileSides | undefined {
  return answers.get(key)?.sides;
}

export class EditorBoundary extends Component<
  { children: ReactNode; sentence: string; testId: string },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center p-8">
        <p
          data-testid={this.props.testId}
          className="max-w-[360px] text-center text-[13px] text-fg2"
        >
          {this.props.sentence}
        </p>
      </div>
    );
  }
}

function Opening() {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <p data-testid="diff-loading" className="text-[13px] text-dim">
        {openingSentence}
      </p>
    </div>
  );
}

function OnScreen({ onSeen }: { onSeen: () => void }) {
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") onSeen();
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
    };
  }, [onSeen]);
  return null;
}

function Editors({
  sides,
  file,
  inline,
  noted,
  handle,
  onMoved,
  flow,
}: {
  sides: Extract<FileSides, { kind: "text" }>;
  file: ChangedFile;
  inline: boolean;
  noted: readonly NoteLines[];
  handle: Ref<DiffHandle> | undefined;
  onMoved: () => void;
  flow: EditorFlow | undefined;
}) {
  const labels = diffLabels(file);
  const only = sideOnly(file.letter);
  if (only === null) {
    return (
      <DiffView
        original={sides.original}
        modified={sides.modified}
        path={file.path}
        inline={inline}
        labels={labels}
        noted={noted}
        handle={handle}
        onMoved={onMoved}
        flow={flow}
      />
    );
  }
  return (
    <SideView
      text={only === "original" ? sides.original : sides.modified}
      side={only}
      path={file.path}
      label={labels[only]}
      noted={noted}
      handle={handle}
      onMoved={onMoved}
      flow={flow}
    />
  );
}

export function sideOnly(letter: ChangeLetter): DiffSide | null {
  if (letter === "A") return "modified";
  if (letter === "D") return "original";
  return null;
}

export function FileDiff({
  workspace,
  view,
  file,
  inline,
  front,
  askable,
  onAnswer,
  waiting,
  noted,
  handle,
  onMoved,
  onShown,
  onSeen,
  flow,
}: FileDiffProps) {
  const place = changesPlace(workspace, view);
  const [listAnswers, setListAnswers] = useState(0);
  const { stamped } = file;
  useEffect(() => {
    if (stamped) return;
    return onAnswer(() => {
      setListAnswers((count) => count + 1);
    });
  }, [stamped, onAnswer]);
  const details = fileVersion(file);
  const version = stamped ? details : `${details}\u0000${String(listAnswers)}`;
  const key = `${place}\u0000${file.path}\u0000${version}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [retried, setRetried] = useState({ key, count: 0 });
  const attempt = retried.key === key ? retried.count : 0;
  const sequence = useRef(0);
  const asking = useRef<string | null>(null);
  const listedFile = useRef(file);
  const { projectId, workspace: workspaceKey } = workspace;
  const { path } = file;
  const isStacked = flow !== undefined;

  useEffect(() => {
    listedFile.current = file;
  }, [file]);

  useEffect(() => {
    const request = `${key}\u0000${String(attempt)}`;
    if (asking.current === request) return;
    asking.current = null;
    sequence.current += 1;
    const asked = sequence.current;
    const listed = listedFile.current;
    const cached = recalled(key);
    if (cached !== undefined) {
      setAnswer({ key, file: listed, sides: cached, failure: null });
      return;
    }
    if (!askable) return;
    asking.current = request;
    const isWanted = () => asked === sequence.current;
    const ask = () =>
      invoke("changes.file", {
        workspace: { projectId, workspace: workspaceKey },
        view,
        path,
      });
    void (isStacked ? inTurn(isWanted, ask) : ask()).then((result) => {
      if (result === undefined || !isWanted()) return;
      asking.current = null;
      const answered: Answer = result.ok
        ? { key, file: listed, sides: result.value, failure: null }
        : { key, file: listed, sides: null, failure: result.error.message };
      if (result.ok && listed.stamped && !passing(answered)) remember(key, result.value);
      setAnswer(answered);
    });
  }, [key, projectId, workspaceKey, view, path, attempt, askable, isStacked]);

  useEffect(() => {
    if (!askable || answer?.key !== key || !passing(answer)) return;
    const again = () => {
      setRetried({ key, count: attempt + 1 });
    };
    const whenVisible = () => {
      if (document.visibilityState === "visible") again();
    };
    const timer = setTimeout(
      () => {
        if (document.visibilityState === "visible") again();
        else document.addEventListener("visibilitychange", whenVisible);
      },
      pollDelay(0, attempt),
    );
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, [answer, key, attempt, askable]);

  useEffect(
    () => () => {
      sequence.current += 1;
      asking.current = null;
    },
    [],
  );

  const ready = answer?.key === key ? undefined : peeked(key);
  const latest: Answer | null =
    ready === undefined ? answer : { key, file, sides: ready, failure: null };
  const drawn = latest?.key === key || waiting === null ? latest : null;
  const text = drawn?.sides?.kind === "text" ? drawn.sides : null;
  const shown = drawn?.file ?? null;
  const current = drawn?.key === key;
  const matches = current || (shown !== null && sameDiff(shown, file));
  useEffect(() => {
    onShown(
      shown === null
        ? null
        : {
            view,
            path: shown.path,
            letter: shown.letter,
            current: matches,
            stamp: shown.stamp,
            text,
          },
    );
  }, [view, shown, text, matches, onShown]);
  useEffect(
    () => () => {
      onShown(null);
    },
    [onShown],
  );

  const isSentence = drawn !== null && text === null;
  useEffect(() => {
    if (isSentence) flow?.onHeight(sentenceHeight);
  }, [isSentence, flow]);

  const seen = front && current && !passing(drawn) ? drawn.file : null;
  const kind = drawn?.sides?.kind;
  const see = useCallback(() => {
    if (seen !== null && kind !== undefined) onSeen(seen, kind);
  }, [seen, kind, onSeen]);

  if (drawn === null && waiting !== null) {
    return <Sentence testId="diff-waiting" text={waiting} />;
  }
  if (drawn === null) return <Opening />;
  const stale = drawn.file.path !== path;
  return (
    <div className={`h-full ${stale ? "opacity-50" : ""}`} aria-busy={stale || undefined}>
      {drawn.sides?.kind === "text" ? (
        <EditorBoundary sentence={editorFailedSentence} testId="changes-sentence">
          <Suspense fallback={<Opening />}>
            <Editors
              sides={drawn.sides}
              file={drawn.file}
              inline={inline}
              noted={stale ? [] : noted}
              handle={handle}
              onMoved={onMoved}
              flow={flow}
            />
            <OnScreen onSeen={see} />
          </Suspense>
        </EditorBoundary>
      ) : (
        <div className="flex h-full items-center justify-center p-8">
          <p
            data-testid="changes-sentence"
            className="max-w-[360px] text-center text-[13px] text-fg2"
          >
            {drawn.sides === null ? drawn.failure : sideSentence(drawn.sides)}
          </p>
          <OnScreen onSeen={see} />
        </div>
      )}
    </div>
  );
}
