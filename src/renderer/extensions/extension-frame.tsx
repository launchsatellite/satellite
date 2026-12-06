import { useEffect, useRef, useState } from "react";
import {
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
import { viewTheme } from "./view-theme.ts";

export interface FrameView {
  extensionId: string;
  viewId: string;
  title: string;
  page: string;
}

export type CallAnswer =
  { ok: true; value: unknown } | { ok: false; code: ViewErrorCode; message: string };

export interface FrameHost {
  answer: (view: FrameView, call: ViewCall, pressed: boolean) => Promise<CallAnswer>;
  onStoreChange: (extensionId: string, listener: (change: ViewStoreChange) => void) => () => void;
}

interface FrameShared {
  context: ViewContext;
  host: FrameHost;
  reloads: number;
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
  leaving: boolean;
}

type Phase = "loading" | "ready" | "failed";

const readyWithinMs = 8000;
const activationMs = 5000;
const hideWithinMs = 1000;
const invalidCall = "Satellite couldn't read that call.";
const busyCall = "This view is waiting on too many calls already.";

const frameSandbox = "allow-scripts allow-same-origin";
const sameOrigin = frameSandbox.includes("allow-same-origin");

export function extensionOrigin(extensionId: string): string {
  return `extension://${extensionId}`;
}

function pageAddress({ extensionId, page }: FrameView): string {
  return new URL(page, `${extensionOrigin(extensionId)}/`).href;
}

function ExtensionFrame({
  view,
  context,
  host,
  reloads,
  testId,
  leaving,
  onGone,
}: ExtensionFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [reached, setReached] = useState<{ key: string; phase: Phase } | null>(null);
  const latest = useRef({ context, host, view, leaving, onGone });
  const ready = useRef(false);
  const origin = sameOrigin ? extensionOrigin(view.extensionId) : "null";
  const target = sameOrigin ? origin : "*";
  const key = `${pageAddress(view)} ${String(reloads)} ${String(attempt)}`;
  const phase = reached?.key === key ? reached.phase : "loading";

  useEffect(() => {
    latest.current = { context, host, view, leaving, onGone };
  });

  useEffect(() => {
    ready.current = false;
    let pending = 0;
    const honoured = { copy: Number.NEGATIVE_INFINITY, open: Number.NEGATIVE_INFINITY };
    const entered = { copy: false, open: false };
    const noteEntry = () => {
      if (frame.current === null || document.activeElement !== frame.current) return;
      entered.copy = true;
      entered.open = true;
    };
    const pressedHere = (call: ViewCall): boolean => {
      if (call.method !== "copy" && call.method !== "open") return false;
      const element = frame.current;
      if (!call.params.activation || element === null) return false;
      if (!navigator.userActivation.isActive || document.activeElement !== element) return false;
      const now = performance.now();
      const { method } = call;
      if (!entered[method] && now - honoured[method] < activationMs) return false;
      entered[method] = false;
      honoured[method] = now;
      return true;
    };
    const post = (message: ParentMessage) => {
      frame.current?.contentWindow?.postMessage(message, target);
    };
    const event = (name: ViewEventName, payload: unknown) => {
      if (ready.current) post({ satellite: 1, kind: "event", name, payload });
    };
    const fail = (id: number, code: ViewErrorCode, message: string) => {
      post({ satellite: 1, kind: "result", id, ok: false, error: { code, message } });
    };
    const run = (call: ViewCall) => {
      if (pending >= viewLimits.callsAtOnce) {
        fail(call.id, "limit", busyCall);
        return;
      }
      pending += 1;
      void latest.current.host
        .answer(latest.current.view, call, pressedHere(call))
        .catch((): CallAnswer => ({ ok: false, code: "failed", message: "That call failed." }))
        .then((answer) => {
          pending -= 1;
          if (answer.ok)
            post({ satellite: 1, kind: "result", id: call.id, ok: true, value: answer.value });
          else fail(call.id, answer.code, answer.message);
        });
    };
    const receive = (message: MessageEvent) => {
      const source = frame.current?.contentWindow;
      if (source == null || message.source !== source || message.origin !== origin) return;
      const data: unknown = message.data;
      if (viewReady.safeParse(data).success) {
        ready.current = true;
        setReached({ key, phase: "ready" });
        const { context: shownContext, view: shownView } = latest.current;
        post({
          satellite: 1,
          kind: "init",
          extensionId: shownView.extensionId,
          viewId: shownView.viewId,
          apiVersion: 1,
          context: shownContext,
          theme: viewTheme(),
          helper: false,
        });
        return;
      }
      if (!ready.current) return;
      if (viewHidden.safeParse(data).success) {
        if (latest.current.leaving) latest.current.onGone();
        return;
      }
      const parsed = viewCall.safeParse(data);
      if (parsed.success) {
        run(parsed.data);
        return;
      }
      const asked = viewCallId.safeParse(data);
      if (asked.success) fail(asked.data.id, "invalid", invalidCall);
    };
    window.addEventListener("message", receive);
    window.addEventListener("blur", noteEntry);
    const stopTheme = onThemeChange(() => {
      event("theme", viewTheme());
    });
    const stopStore = latest.current.host.onStoreChange(view.extensionId, (change) => {
      event("store", change);
    });
    const late = window.setTimeout(() => {
      if (!ready.current) setReached({ key, phase: "failed" });
    }, readyWithinMs);
    return () => {
      window.clearTimeout(late);
      window.removeEventListener("message", receive);
      window.removeEventListener("blur", noteEntry);
      stopTheme();
      stopStore();
    };
  }, [key, origin, target, view.extensionId]);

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
    frame.current?.contentWindow?.postMessage(message, target);
    const timer = window.setTimeout(gone, hideWithinMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [leaving, target]);

  const contextText = JSON.stringify(context);
  useEffect(() => {
    if (!ready.current) return;
    const message: ParentMessage = {
      satellite: 1,
      kind: "event",
      name: "context",
      payload: latest.current.context,
    };
    frame.current?.contentWindow?.postMessage(message, target);
  }, [contextText, target]);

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
          sandbox={frameSandbox}
          referrerPolicy="no-referrer"
          data-testid={`${testId}-frame`}
          className={`min-h-0 w-full flex-1 border-0 bg-transparent ${phase === "ready" ? "" : "invisible"}`}
        />
      )}
    </div>
  );
}

export function ExtensionSlot({
  shown,
  ...shared
}: FrameShared & { shown: { id: string; view: FrameView } | undefined }) {
  const [entries, setEntries] = useState<readonly SlotEntry[]>([]);
  const live = entries.filter((entry) => !entry.leaving);
  const settled =
    shown === undefined ? live.length === 0 : live.length === 1 && live[0]?.id === shown.id;
  if (!settled) {
    setEntries((current) => [
      ...current.map((entry) => (entry.leaving ? entry : { ...entry, leaving: true })),
      ...(shown === undefined
        ? []
        : [{ id: shown.id, mount: crypto.randomUUID(), view: shown.view, leaving: false }]),
    ]);
  }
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
