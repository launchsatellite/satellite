import { useEffect, useMemo, useRef } from "react";
import type { BridgeErrorCode, BridgeResult } from "../../shared/bridge-contract.ts";
import type { ViewCall, ViewErrorCode } from "../../shared/extensions/view-messages.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import type { CallAnswer, FrameHost, FrameState, FrameView } from "./extension-frame.tsx";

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

async function store(
  view: FrameView,
  call: Extract<ViewCall, { method: `store.${string}` }>,
  selected: string | null,
): Promise<CallAnswer> {
  const { shared = false, project: asked } = call.params;
  const project = shared ? null : (asked ?? selected);
  if (!shared && project === null) {
    return { ok: false, code: "no-project", message: noProject };
  }
  const place = { id: view.extensionId, project };
  switch (call.method) {
    case "store.read":
      return answered(
        await invoke("extensions.store-read", { ...place, name: call.params.name }),
        ({ text }) => text,
      );
    case "store.write":
      return answered(
        await invoke("extensions.store-write", {
          ...place,
          name: call.params.name,
          text: call.params.text,
        }),
        () => null,
      );
    case "store.list":
      return answered(await invoke("extensions.store-list", place), ({ names }) => names);
    case "store.remove":
      return answered(
        await invoke("extensions.store-remove", { ...place, name: call.params.name }),
        () => null,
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
  return useMemo(
    (): FrameHost => ({
      answer: async (view: FrameView, call: ViewCall, frame: FrameState): Promise<CallAnswer> => {
        switch (call.method) {
          case "context":
            return { ok: true, value: frame.context() };
          case "open":
            return open(call.params.url, view, frame, latest.current.onOpen);
          default:
            return store(view, call, frame.context().project?.id ?? null);
        }
      },
      onStoreChange: (extensionId, listener) =>
        subscribe("extensions.store-changed", ({ id, project, name }) => {
          if (id === extensionId) listener({ name, shared: project === null, project });
        }),
    }),
    [],
  );
}
