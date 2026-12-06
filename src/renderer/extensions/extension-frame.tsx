import { useEffect, useRef, useState } from "react";
import {
  viewCall,
  viewCallId,
  viewLimits,
  viewReady,
  type ParentMessage,
  type ViewCall,
  type ViewContext,
  type ViewErrorCode,
  type ViewEventName,
  type ViewStoreChange,
} from "../../shared/extensions/view-messages.ts";
import { Button } from "../ui/button.tsx";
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

interface ExtensionFrameProps {
  view: FrameView;
  context: ViewContext;
  host: FrameHost;
  reloads: number;
  testId: string;
}

type Phase = "loading" | "ready" | "failed";

const readyWithinMs = 8000;
const activationMs = 5000;
const invalidCall = "Satellite couldn't read that call.";
const busyCall = "This view is waiting on too many calls already.";

export function extensionOrigin(extensionId: string): string {
  return `extension://${extensionId}`;
}

function pageAddress({ extensionId, page }: FrameView): string {
  return new URL(page, `${extensionOrigin(extensionId)}/`).href;
}

export function ExtensionFrame({ view, context, host, reloads, testId }: ExtensionFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [reached, setReached] = useState<{ key: string; phase: Phase } | null>(null);
  const latest = useRef({ context, host, view });
  const ready = useRef(false);
  const origin = extensionOrigin(view.extensionId);
  const key = `${pageAddress(view)} ${String(reloads)} ${String(attempt)}`;
  const phase = reached?.key === key ? reached.phase : "loading";

  useEffect(() => {
    latest.current = { context, host, view };
  });

  useEffect(() => {
    ready.current = false;
    let pending = 0;
    let honouredAt = Number.NEGATIVE_INFINITY;
    let entered = false;
    const noteEntry = () => {
      if (frame.current !== null && document.activeElement === frame.current) entered = true;
    };
    const pressedHere = (call: ViewCall): boolean => {
      if (call.method !== "copy" && call.method !== "open") return false;
      const element = frame.current;
      if (!call.params.pressed || element === null) return false;
      if (!navigator.userActivation.isActive || document.activeElement !== element) return false;
      const now = performance.now();
      if (!entered && now - honouredAt < activationMs) return false;
      entered = false;
      honouredAt = now;
      return true;
    };
    const post = (message: ParentMessage) => {
      frame.current?.contentWindow?.postMessage(message, origin);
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
  }, [key, origin, view.extensionId]);

  const contextText = JSON.stringify(context);
  useEffect(() => {
    if (!ready.current) return;
    const message: ParentMessage = {
      satellite: 1,
      kind: "event",
      name: "context",
      payload: latest.current.context,
    };
    frame.current?.contentWindow?.postMessage(message, origin);
  }, [contextText, origin]);

  return (
    <div data-testid={testId} data-phase={phase} className="relative flex min-h-0 flex-1 flex-col">
      {phase === "failed" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-[13px] text-fg2">{view.title} didn't load.</p>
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
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="no-referrer"
          data-testid={`${testId}-frame`}
          className={`min-h-0 w-full flex-1 border-0 bg-transparent ${phase === "ready" ? "" : "invisible"}`}
        />
      )}
    </div>
  );
}
