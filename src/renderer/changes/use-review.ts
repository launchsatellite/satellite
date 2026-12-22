import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import type { ChangedFile, ChangesView, FileSides } from "../../shared/bridge-contract.ts";
import type { ChangeStep } from "../diff/change-steps.ts";
import type { DiffHandle } from "../diff/read-only-editor.tsx";
import { rowName } from "./change-words.ts";
import { sideOnly, type ShownText } from "./file-diff.tsx";
import { fileAfter, reviewStep } from "./review-keys.ts";
import { isUnopened, type OpenedFiles } from "./opened-files.ts";
import type { OpenDiff } from "./use-open-diffs.ts";
import { changesPlace, isVisible, sameDiff } from "./use-changes.ts";

interface Reached {
  place: string;
  file: ChangedFile;
  at: string;
}
interface ReviewInput {
  diff: OpenDiff | null;
  files: readonly ChangedFile[];
  visit: number | null;
  answeredVisit: number | null;
  front: boolean;
  opened: OpenedFiles;
  onSee: (file: ChangedFile, shown: FileSides["kind"]) => void;
  onOpen: (view: ChangesView, path: string) => void;
  onFollow: (path: string) => void;
}
interface Entering {
  path: string;
  direction: 1 | -1;
  name: string;
}
interface ReviewPress {
  event: KeyboardEvent<HTMLElement>;
  view: ChangesView;
  files: readonly ChangedFile[];
  focused: string | undefined;
}
export interface Review {
  all: boolean;
  onAll: (all: boolean) => void;
  onFollow: (path: string) => void;
  isTwoSided: boolean;
  file: ChangedFile | undefined;
  seenInFront: boolean;
  onSeen: (file: ChangedFile, shown: FileSides["kind"]) => void;
  press: (press: ReviewPress) => string | undefined;
  reached: string | null;
  said: { text: string; count: number };
  shown: ShownText | null;
  handle: DiffHandle | null;
  onHandle: (handle: DiffHandle | null) => void;
  onShown: (shown: ShownText | null) => void;
  onMoved: () => void;
}

const noDiffSentence = "No diff of this file is on screen to move through.";

export function typesText(target: EventTarget): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
    !target.readOnly
  );
}

function fileName(files: readonly ChangedFile[], index: number): string {
  const file = files[index];
  const name = file === undefined ? "" : rowName(file);
  return `${name}, file ${String(index + 1)} of ${String(files.length)}`;
}

function onVisibility(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);
  return () => {
    document.removeEventListener("visibilitychange", changed);
  };
}

export function useVisit(diff: OpenDiff | null, front: boolean): number | null {
  const visible = useSyncExternalStore(onVisibility, isVisible);
  const key =
    visible && front && diff !== null
      ? `${changesPlace(diff.workspace, diff.view)}\u0000${diff.path}`
      : null;
  const [visit, setVisit] = useState({ key, count: 0 });
  if (visit.key !== key) setVisit({ key, count: visit.count + 1 });
  return key === null ? null : visit.count;
}

export function useReview({
  diff,
  files: diffFiles,
  visit,
  answeredVisit,
  front,
  opened,
  onSee,
  onOpen,
  onFollow,
}: ReviewInput): Review {
  const [all, setAll] = useState(false);
  const entering = useRef<Entering | null>(null);
  const [handle, setHandle] = useState<DiffHandle | null>(null);
  const [shown, setShown] = useState<ShownText | null>(null);
  const [reached, setReached] = useState<Reached | null>(null);
  const [said, setSaid] = useState({ text: "", count: 0 });
  const say = useCallback((text: string) => {
    setSaid((last) => ({ text, count: last.count + 1 }));
  }, []);
  const place = diff === null ? null : changesPlace(diff.workspace, diff.view);

  const file = diff === null ? undefined : diffFiles.find(({ path }) => path === diff.path);
  const openPath = diff?.path;
  const [drawnVisit, setDrawnVisit] = useState<number | null>(null);
  const onSeen = useCallback(
    (seen: ChangedFile, kind: FileSides["kind"]) => {
      onSee(seen, kind);
      if (seen.path === openPath) setDrawnVisit(visit);
    },
    [onSee, visit, openPath],
  );
  const seenNow =
    visit !== null &&
    answeredVisit === visit &&
    drawnVisit === visit &&
    place !== null &&
    file !== undefined &&
    !isUnopened(opened, place, file, false);
  const [seenVisit, setSeenVisit] = useState<number | null>(null);
  if (seenNow && seenVisit !== visit) setSeenVisit(visit);

  const land = useCallback(
    (step: ChangeStep | null, before = "") => {
      if (step === null || place === null || file === undefined) {
        setReached(null);
        say(noDiffSentence);
        return;
      }
      const at = String(step.index + 1);
      const count = String(step.count);
      setReached({ place, file, at: `${at}/${count}` });
      say(`${before}Change ${at} of ${count}`);
    },
    [place, file, say],
  );
  const ready = front && file !== undefined && shown?.current === true && shown.path === file.path;

  const latestPath = useRef(openPath);
  useEffect(() => {
    latestPath.current = openPath;
  }, [openPath]);
  const whenReady = useCallback(
    (run: (handle: DiffHandle) => void) => {
      handle?.ready(() => {
        if (latestPath.current === openPath) run(handle);
      });
    },
    [handle, openPath],
  );

  const enter = (direction: 1 | -1): boolean => {
    if (!all || diff === null) return false;
    const target = fileAfter(diffFiles, diff.path, undefined, direction);
    const next = diffFiles[target];
    if (next === undefined || next.path === diff.path) return false;
    const name = fileName(diffFiles, target);
    entering.current = { path: next.path, direction, name };
    setReached(null);
    say(name);
    onOpen(diff.view, next.path);
    return true;
  };

  const stepChange = (direction: 1 | -1) => {
    if (!ready && entering.current !== null) return;
    entering.current = null;
    if (ready && shown.text === null && enter(direction)) return;
    if (!ready || handle === null) {
      land(null);
      return;
    }
    whenReady((shownDiff) => {
      const step = shownDiff.step(direction, all ? "leave" : "stay");
      if (step !== null) land(step);
      else if (!enter(direction)) land(shownDiff.step(direction, "stay"));
    });
  };

  useEffect(() => {
    const waiting = entering.current;
    if (waiting === null) return;
    const hasNoText = ready && shown.text === null;
    if (waiting.path !== openPath || hasNoText) entering.current = null;
    if (waiting.path !== openPath || !ready || handle === null) return;
    entering.current = null;
    whenReady((shownDiff) => {
      const step = shownDiff.step(waiting.direction, "enter");
      if (step !== null) land(step, `${waiting.name}. `);
    });
  }, [openPath, ready, shown, handle, whenReady, land]);

  const press = ({ event, view, files, focused }: ReviewPress): string | undefined => {
    const step = reviewStep({
      key: event.key,
      code: event.code,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      isComposing: event.nativeEvent.isComposing,
    });
    if (step === undefined || step.unit === "note" || typesText(event.target)) return undefined;
    event.preventDefault();
    if (step.unit === "change") {
      stepChange(step.direction);
      return undefined;
    }
    entering.current = null;
    const open = diff?.view === view ? diff : null;
    const target = fileAfter(files, open?.path, focused, step.direction);
    const next = files[target];
    if (next === undefined) return undefined;
    if (all || !front || next.path !== open?.path) onOpen(view, next.path);
    if (focused === undefined || focused === next.path) {
      say(fileName(files, target));
    }
    return next.path;
  };

  const onMoved = useCallback(() => {
    setReached(null);
  }, []);
  const onShown = useCallback((next: ShownText | null) => {
    setShown(next);
    setReached((last) => (next?.text != null && last?.file.path === next.path ? last : null));
  }, []);
  const stillThere =
    reached?.place === place &&
    file !== undefined &&
    (reached.file === file || sameDiff(reached.file, file));
  const isText = shown !== null && shown.text !== null;
  return {
    all,
    onAll: setAll,
    onFollow,
    isTwoSided: all || (isText && sideOnly(shown.letter) === null),
    file,
    seenInFront: visit !== null && seenVisit === visit,
    onSeen,
    press,
    reached: stillThere ? reached.at : null,
    said,
    shown,
    handle,
    onHandle: setHandle,
    onShown,
    onMoved,
  };
}
