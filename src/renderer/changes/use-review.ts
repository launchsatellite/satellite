import { useCallback, useState, type KeyboardEvent } from "react";
import type { ChangedFile, ChangesView } from "../../shared/bridge-contract.ts";
import type { DiffHandle } from "../diff/read-only-editor.tsx";
import { rowName } from "./change-words.ts";
import type { ShownText } from "./file-diff.tsx";
import { fileAfter, reviewStep } from "./review-keys.ts";
import { isUnopened, type OpenedFiles } from "./opened-files.ts";
import type { OpenDiff } from "./use-open-diffs.ts";
import { changesPlace } from "./use-changes.ts";

interface Reached {
  place: string;
  path: string;
  stamp: string;
  at: string;
}
interface ReviewInput {
  diff: OpenDiff | null;
  files: readonly ChangedFile[];
  front: boolean;
  opened: OpenedFiles;
  onOpen: (view: ChangesView, path: string) => void;
}
interface ReviewPress {
  event: KeyboardEvent<HTMLElement>;
  view: ChangesView;
  files: readonly ChangedFile[];
  focused: string | undefined;
}
export interface Review {
  file: ChangedFile | undefined;
  seenInFront: boolean;
  press: (press: ReviewPress) => string | undefined;
  reached: string | null;
  said: { text: string; count: number };
  shown: ShownText | null;
  onHandle: (handle: DiffHandle | null) => void;
  onShown: (shown: ShownText | null) => void;
  onMoved: () => void;
}

const noDiffSentence = "No diff of this file is on screen to move through.";

function typesText(target: EventTarget): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest(".find-widget") !== null || target.isContentEditable) return true;
  return (
    (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
    !target.readOnly
  );
}

export function useReview({ diff, files: diffFiles, front, opened, onOpen }: ReviewInput): Review {
  const [last, setLast] = useState<{ place: string; path: string; index: number } | null>(null);
  const [handle, setHandle] = useState<DiffHandle | null>(null);
  const [shown, setShown] = useState<ShownText | null>(null);
  const [reached, setReached] = useState<Reached | null>(null);
  const [said, setSaid] = useState({ text: "", count: 0 });
  const say = (text: string) => {
    setSaid((last) => ({ text, count: last.count + 1 }));
  };
  const place = diff === null ? null : changesPlace(diff.workspace, diff.view);

  const index = diff === null ? -1 : diffFiles.findIndex(({ path }) => path === diff.path);
  const file = diffFiles[index];
  if (place !== null && file !== undefined) {
    if (last?.place !== place || last.path !== file.path || last.index !== index) {
      setLast({ place, path: file.path, index });
    }
  }
  const frontKey = front && place !== null && diff !== null ? `${place}\u0000${diff.path}` : null;
  const seenNow =
    frontKey !== null &&
    place !== null &&
    file !== undefined &&
    !isUnopened(opened, place, file, false);
  const [seenKey, setSeenKey] = useState<string | null>(null);
  const seen = seenNow || seenKey === frontKey ? frontKey : null;
  if (seenKey !== seen) setSeenKey(seen);
  const lastIndex =
    last !== null && last.place === place && last.path === diff?.path ? last.index : 0;

  const stepChange = (direction: 1 | -1) => {
    const ready = front && shown?.current === true && shown.path === file?.path;
    const step = ready ? (handle?.step(direction) ?? null) : null;
    if (step === null || place === null || file === undefined) {
      setReached(null);
      say(noDiffSentence);
      return;
    }
    const at = String(step.index + 1);
    const count = String(step.count);
    setReached({ place, path: file.path, stamp: file.stamp, at: `${at}/${count}` });
    say(`Change ${at} of ${count}`);
  };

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
    if (step === undefined || typesText(event.target)) return undefined;
    event.preventDefault();
    if (step.unit === "change") {
      stepChange(step.direction);
      return undefined;
    }
    const open = diff?.view === view ? diff : null;
    const start = open === null ? undefined : { path: open.path, index: lastIndex };
    const target = fileAfter(files, start, focused, step.direction);
    const next = files[target];
    if (next === undefined) return undefined;
    if (!front || next.path !== open?.path) onOpen(view, next.path);
    if (focused === undefined || focused === next.path) {
      say(`${rowName(next)}, file ${String(target + 1)} of ${String(files.length)}`);
    }
    return next.path;
  };

  const onMoved = useCallback(() => {
    setReached(null);
  }, []);
  const stillThere =
    reached !== null &&
    reached.place === place &&
    reached.path === file?.path &&
    reached.stamp === file.stamp;
  return {
    file,
    seenInFront: seen !== null,
    press,
    reached: stillThere ? reached.at : null,
    said,
    shown,
    onHandle: setHandle,
    onShown: setShown,
    onMoved,
  };
}
