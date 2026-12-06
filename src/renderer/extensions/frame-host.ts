import { useEffect, useMemo, useRef } from "react";
import type { BridgeErrorCode, BridgeResult } from "../../shared/bridge-contract.ts";
import type {
  ViewCall,
  ViewContext,
  ViewErrorCode,
} from "../../shared/extensions/view-messages.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";
import type { CallAnswer, FrameHost, FrameView } from "./extension-frame.tsx";

interface FrameHostOptions {
  context: ViewContext;
  onOpen: (url: string, title: string) => boolean;
}

const pressFirst = "A view can do that only right after you press something in it, once per press.";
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

async function copy(text: string, pressed: boolean): Promise<CallAnswer> {
  if (!pressed) return refused(pressFirst);
  const result = await invoke("extensions.copy", { text });
  return answered(result, () => null);
}

function open(
  url: string,
  pressed: boolean,
  view: FrameView,
  onOpen: FrameHostOptions["onOpen"],
): CallAnswer {
  const address = URL.parse(url);
  if (address === null || (address.protocol !== "https:" && address.protocol !== "http:")) {
    return { ok: false, code: "invalid", message: webOnly };
  }
  if (!pressed) return refused(pressFirst);
  if (!onOpen(address.href, view.title)) return refused(askingAlready);
  return { ok: true, value: null };
}

export function useFrameHost({ context, onOpen }: FrameHostOptions): FrameHost {
  const latest = useRef({ context, onOpen });
  useEffect(() => {
    latest.current = { context, onOpen };
  });
  return useMemo(
    (): FrameHost => ({
      answer: async (view: FrameView, call: ViewCall, pressed: boolean): Promise<CallAnswer> => {
        switch (call.method) {
          case "context":
            return { ok: true, value: latest.current.context };
          case "copy":
            return copy(call.params.text, pressed);
          case "open":
            return open(call.params.url, pressed, view, latest.current.onOpen);
          default:
            return store(view, call, latest.current.context.project?.id ?? null);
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
