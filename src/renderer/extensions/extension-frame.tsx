import { useEffect, useRef, useState } from "react";
import {
  oversizeWrite,
  viewCall,
  viewCallId,
  viewLimits,
  viewHidden,
  viewReady,
  type ParentMessage,
  type ViewCall,
  type ViewContext,
  type ViewErrorCode,
  type ViewEventName,
  type ViewStoreChange,
} from "../../shared/extensions/view-messages.ts";
import { Button } from "../ui/button.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { onThemeChange } from "../ui/shown-theme.ts";
import { type ViewGround, viewTheme } from "./view-theme.ts";

export interface FrameView {
  extensionId: string;
  viewId: string;
  title: string;
  page: string;
  helper: boolean;
}

export type CallAnswer =
  { ok: true; value: unknown } | { ok: false; code: ViewErrorCode; message: string };

export interface FrameState {
  context: () => ViewContext;
  leaving: () => boolean;
  declined: () => boolean;
  decline: () => void;
}

export interface FrameHost {
  answer: (view: FrameView, call: ViewCall, frame: FrameState) => Promise<CallAnswer>;
  onStoreChange: (
    extensionId: string,
    frame: FrameState,
    listener: (change: ViewStoreChange) => void,
  ) => () => void;
  onHelper: (extensionId: string, listener: (text: string | null) => void) => () => void;
  onHideAsked: (extensionId: string, hide: () => Promise<void>) => () => void;
}

interface FrameShared {
  ground: ViewGround;
  context: ViewContext;
  host: FrameHost;
  testId: string;
}

interface ExtensionFrameProps extends FrameShared {
  view: FrameView;
  leaving: boolean;
  onGone: () => void;
}

interface SlotEntry {
  id: string;
  mount: string;
  view: FrameView;
  reloads: number;
  leaving: boolean;
}

type Phase = "loading" | "ready" | "failed";

const readyWithinMs = 8000;
const hideWithinMs = 1000;
const invalidCall = "Satellite couldn't read that call.";
const busyCall = "This view is waiting on too many calls already.";
const tooBig = "A stored file holds at most 1 MiB.";

function extensionOrigin(extensionId: string): string {
  return `extension://${extensionId}`;
}

function pageAddress({ extensionId, page }: FrameView): string {
  return new URL(page, `${extensionOrigin(extensionId)}/`).href;
}

function ExtensionFrame({
  view,
  ground,
  context,
  host,
  testId,
  leaving,
  onGone,
}: ExtensionFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [reached, setReached] = useState<{ key: string; phase: Phase } | null>(null);
  const latest = useRef({ ground, context, host, view, leaving, onGone });
  const ready = useRef(false);
  const liveContext = useRef(context);
  const key = `${pageAddress(view)} ${String(attempt)}`;
  const phase = reached?.key === key ? reached.phase : "loading";

  useEffect(() => {
    latest.current = { ground, context, host, view, leaving, onGone };
    if (!leaving) liveContext.current = context;
  });

  useEffect(() => {
    ready.current = false;
    let pending = 0;
    let declined = false;
    const hiddenWaiters: (() => void)[] = [];
    const state: FrameState = {
      context: () => liveContext.current,
      leaving: () => latest.current.leaving,
      declined: () => declined,
      decline: () => {
        declined = true;
      },
    };
    const shownWindow = () => frame.current?.contentWindow ?? null;
    const postTo = (target: Window | null, message: ParentMessage) => {
      if (target !== null && target === shownWindow()) target.postMessage(message, "*");
    };
    const post = (message: ParentMessage) => {
      postTo(shownWindow(), message);
    };
    const event = (name: ViewEventName, payload: unknown) => {
      if (ready.current) post({ satellite: 1, kind: "event", name, payload });
    };
    const failTo = (target: Window | null, id: number, code: ViewErrorCode, message: string) => {
      postTo(target, { satellite: 1, kind: "result", id, ok: false, error: { code, message } });
    };
    const run = (call: ViewCall) => {
      const target = shownWindow();
      if (pending >= viewLimits.callsAtOnce) {
        failTo(target, call.id, "limit", busyCall);
        return;
      }
      pending += 1;
      void latest.current.host
        .answer(latest.current.view, call, state)
        .catch((): CallAnswer => ({ ok: false, code: "failed", message: "That call failed." }))
        .then((answer) => {
          pending -= 1;
          if (answer.ok) {
            postTo(target, {
              satellite: 1,
              kind: "result",
              id: call.id,
              ok: true,
              value: answer.value,
            });
          } else failTo(target, call.id, answer.code, answer.message);
        });
    };
    const receive = (message: MessageEvent) => {
      const source = frame.current?.contentWindow;
      if (source == null || message.source !== source || message.origin !== "null") return;
      const data: unknown = message.data;
      if (viewReady.safeParse(data).success) {
        if (!ready.current) {
          ready.current = true;
          setReached({ key, phase: "ready" });
        }
        const shownView = latest.current.view;
        post({
          satellite: 1,
          kind: "init",
          extensionId: shownView.extensionId,
          viewId: shownView.viewId,
          apiVersion: 1,
          context: liveContext.current,
          theme: viewTheme(latest.current.ground),
          helper: shownView.helper,
        });
        return;
      }
      if (!ready.current) return;
      if (viewHidden.safeParse(data).success) {
        for (const settle of hiddenWaiters.splice(0)) settle();
        if (latest.current.leaving) latest.current.onGone();
        return;
      }
      const parsed = viewCall.safeParse(data);
      if (parsed.success) {
        run(parsed.data);
        return;
      }
      const oversize = oversizeWrite.safeParse(data);
      if (oversize.success) {
        failTo(shownWindow(), oversize.data.id, "limit", tooBig);
        return;
      }
      const asked = viewCallId.safeParse(data);
      if (asked.success) failTo(shownWindow(), asked.data.id, "invalid", invalidCall);
    };
    window.addEventListener("message", receive);
    const stopTheme = onThemeChange(() => {
      event("theme", viewTheme(latest.current.ground));
    });
    const stopStore = latest.current.host.onStoreChange(view.extensionId, state, (change) => {
      event("store", change);
    });
    const stopHelper = latest.current.host.onHelper(view.extensionId, (text) => {
      if (text === null) event("helper-exit", null);
      else event("helper", text);
    });
    const stopHide = latest.current.host.onHideAsked(
      view.extensionId,
      () =>
        new Promise<void>((settle) => {
          if (!ready.current) {
            settle();
            return;
          }
          hiddenWaiters.push(settle);
          window.setTimeout(settle, hideWithinMs);
          post({ satellite: 1, kind: "event", name: "hide", payload: null });
        }),
    );
    const late = window.setTimeout(() => {
      if (!ready.current) setReached({ key, phase: "failed" });
    }, readyWithinMs);
    return () => {
      window.clearTimeout(late);
      window.removeEventListener("message", receive);
      stopTheme();
      stopStore();
      stopHelper();
      stopHide();
      for (const settle of hiddenWaiters.splice(0)) settle();
    };
  }, [key, view.extensionId]);

  useEffect(() => {
    if (!leaving) return;
    const gone = () => {
      latest.current.onGone();
    };
    if (!ready.current) {
      gone();
      return;
    }
    const message: ParentMessage = { satellite: 1, kind: "event", name: "hide", payload: null };
    frame.current?.contentWindow?.postMessage(message, "*");
    const timer = window.setTimeout(gone, hideWithinMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [leaving]);

  const contextText = JSON.stringify(context);
  useEffect(() => {
    if (!ready.current || latest.current.leaving) return;
    const message: ParentMessage = {
      satellite: 1,
      kind: "event",
      name: "context",
      payload: latest.current.context,
    };
    frame.current?.contentWindow?.postMessage(message, "*");
  }, [contextText]);

  return (
    <div
      data-testid={leaving ? `${testId}-leaving` : testId}
      data-phase={phase}
      hidden={leaving}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      {phase === "failed" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-[13px] text-fg2">
            <VisibleName text={view.title} /> didn't load.
          </p>
          <Button
            variant="secondary"
            size="small"
            icon="refresh"
            onClick={() => {
              setAttempt((count) => count + 1);
            }}
            testId={`${testId}-reload`}
          >
            Reload
          </Button>
        </div>
      ) : (
        <iframe
          key={key}
          ref={frame}
          src={pageAddress(view)}
          title={view.title}
          sandbox="allow-scripts"
          allow="clipboard-write"
          referrerPolicy="no-referrer"
          data-testid={`${testId}-frame`}
          className={`min-h-0 w-full flex-1 border-0 bg-transparent ${phase === "ready" ? "" : "invisible"}`}
        />
      )}
    </div>
  );
}

function nextEntries(
  entries: readonly SlotEntry[],
  shown: { id: string; view: FrameView } | undefined,
  reloads: number,
): SlotEntry[] | undefined {
  let changed = false;
  const next = entries.map((entry) => {
    if (entry.leaving || (entry.id === shown?.id && entry.reloads === reloads)) return entry;
    changed = true;
    return { ...entry, leaving: true };
  });
  if (shown !== undefined && !next.some((entry) => entry.id === shown.id)) {
    next.push({
      id: shown.id,
      mount: crypto.randomUUID(),
      view: shown.view,
      reloads,
      leaving: false,
    });
    changed = true;
  }
  return changed ? next : undefined;
}

export function ExtensionSlot({
  shown,
  reloads,
  ...shared
}: FrameShared & { shown: { id: string; view: FrameView } | undefined; reloads: number }) {
  const [entries, setEntries] = useState<readonly SlotEntry[]>([]);
  const next = nextEntries(entries, shown, reloads);
  if (next !== undefined) setEntries(next);
  return entries.map((entry) => (
    <ExtensionFrame
      key={entry.mount}
      {...shared}
      view={!entry.leaving && shown?.id === entry.id ? shown.view : entry.view}
      leaving={entry.leaving}
      onGone={() => {
        setEntries((current) => current.filter((each) => each.mount !== entry.mount));
      }}
    />
  ));
}
