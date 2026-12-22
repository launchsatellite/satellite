import { useEffect, useMemo, useRef } from "react";
import type { BridgeErrorCode, BridgeResult } from "../../shared/bridge-contract.ts";
import type {
  ViewCall,
  ViewErrorCode,
  ViewStoreChange,
} from "../../shared/extensions/view-messages.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import type { CallAnswer, FrameHost, FrameState, FrameView } from "./extension-frame.tsx";

interface Watcher {
  extensionId: string;
  frame: FrameState;
  listener: (change: ViewStoreChange) => void;
}

interface FrameHostOptions {
  onOpen: (url: string, title: string, onCancel: () => void) => boolean;
}

const leavingNow = "This view is closing, so it can't ask for a link now.";
const declinedAlready = "You said no to a link from this view. Show it again to ask once more.";
const askingAlready = "Satellite is already asking about a link. Answer that first.";
const noProject = "Select a project first, or keep this file shared.";
const viewCodes: Record<BridgeErrorCode, ViewErrorCode> = {
  "unknown-channel": "failed",
  "invalid-request": "invalid",
  "refused-sender": "refused",
  "not-found": "not-found",
  "tool-missing": "failed",
  limit: "limit",
  refused: "refused",
  failed: "failed",
};
const webOnly = "A view can open only http or https addresses.";

function refused(message: string): CallAnswer {
  return { ok: false, code: "refused", message };
}

function answered<T>(result: BridgeResult<T>, value: (answer: T) => unknown): CallAnswer {
  return result.ok
    ? { ok: true, value: value(result.value) }
    : { ok: false, code: viewCodes[result.error.code], message: result.error.message };
}

type Tell = (extensionId: string, change: ViewStoreChange) => void;

async function store(
  view: FrameView,
  call: Extract<ViewCall, { method: `store.${string}` }>,
  selected: string | null,
  tell: Tell,
): Promise<CallAnswer> {
  const { shared = false, project: asked } = call.params;
  const project = shared ? null : (asked ?? selected);
  if (!shared && project === null) {
    return { ok: false, code: "no-project", message: noProject };
  }
  const place = { id: view.extensionId, project };
  const told = (result: BridgeResult<unknown>, name: string) => {
    if (result.ok) tell(view.extensionId, { name, shared: project === null, project });
    return answered(result, () => null);
  };
  switch (call.method) {
    case "store.read":
      return answered(
        await invoke("extensions.store-read", { ...place, name: call.params.name }),
        ({ text }) => text,
      );
    case "store.write":
      return told(
        await invoke("extensions.store-write", {
          ...place,
          name: call.params.name,
          text: call.params.text,
        }),
        call.params.name,
      );
    case "store.list":
      return answered(await invoke("extensions.store-list", place), ({ names }) => names);
    case "store.remove":
      return told(
        await invoke("extensions.store-remove", { ...place, name: call.params.name }),
        call.params.name,
      );
  }
}

function open(
  url: string,
  view: FrameView,
  frame: FrameState,
  onOpen: FrameHostOptions["onOpen"],
): CallAnswer {
  const address = URL.parse(url);
  if (address === null || (address.protocol !== "https:" && address.protocol !== "http:")) {
    return { ok: false, code: "invalid", message: webOnly };
  }
  if (frame.leaving()) return refused(leavingNow);
  if (frame.declined()) return refused(declinedAlready);
  if (!onOpen(address.href, view.title, frame.decline)) return refused(askingAlready);
  return { ok: true, value: null };
}

export function useFrameHost({ onOpen }: FrameHostOptions): FrameHost {
  const latest = useRef({ onOpen });
  useEffect(() => {
    latest.current = { onOpen };
  });
  const watchers = useRef(new Set<Watcher>());
  const hiders = useRef(new Map<() => Promise<void>, string>());
  useEffect(
    () =>
      subscribe("extensions.hide-views", ({ ask, id }) => {
        const asked = [...hiders.current].filter(
          ([, extensionId]) => id === null || extensionId === id,
        );
        void Promise.allSettled(asked.map(([hide]) => hide())).then(() =>
          invoke("extensions.views-hidden", { ask }),
        );
      }),
    [],
  );
  return useMemo(
    (): FrameHost => ({
      answer: async (view: FrameView, call: ViewCall, frame: FrameState): Promise<CallAnswer> => {
        switch (call.method) {
          case "context":
            return { ok: true, value: frame.context() };
          case "open":
            return open(call.params.url, view, frame, latest.current.onOpen);
          case "helper.send":
            return answered(
              await invoke("extensions.helper-send", {
                id: view.extensionId,
                text: call.params.text,
              }),
              () => null,
            );
          case "helper.restart":
            return answered(
              await invoke("extensions.helper-restart", { id: view.extensionId }),
              () => null,
            );
          default:
            return store(view, call, frame.context().project?.id ?? null, (id, change) => {
              for (const watcher of watchers.current) {
                if (watcher.extensionId === id && watcher.frame !== frame) watcher.listener(change);
              }
            });
        }
      },
      onStoreChange: (extensionId, frame, listener) => {
        const watcher = { extensionId, frame, listener };
        watchers.current.add(watcher);
        const stop = subscribe("extensions.store-changed", ({ id, project, name }) => {
          if (id === extensionId) listener({ name, shared: project === null, project });
        });
        return () => {
          watchers.current.delete(watcher);
          stop();
        };
      },
      onHelper: (extensionId, listener) =>
        subscribe("extensions.helper-message", (event) => {
          if (event.id === extensionId) listener(event.kind === "message" ? event.text : null);
        }),
      onHideAsked: (extensionId, hide) => {
        hiders.current.set(hide, extensionId);
        return () => {
          hiders.current.delete(hide);
        };
      },
    }),
    [],
  );
}
