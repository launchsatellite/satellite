import { useEffect, useMemo, useRef } from "react";
import type { ViewCall, ViewContext } from "../../shared/extensions/view-messages.ts";
import { invoke } from "../bridge/bridge-client.ts";
import type { CallAnswer, FrameHost, FrameView } from "./extension-frame.tsx";

interface FrameHostOptions {
  context: ViewContext;
  onOpen: (url: string, title: string) => boolean;
}

const pressFirst = "A view can do that only right after you press something in it, once per press.";
const askingAlready = "Satellite is already asking about a link. Answer that first.";
const webOnly = "A view can open only http or https addresses.";

function refused(message: string): CallAnswer {
  return { ok: false, code: "refused", message };
}

async function copy(text: string, pressed: boolean): Promise<CallAnswer> {
  if (!pressed) return refused(pressFirst);
  const result = await invoke("extensions.copy", { text });
  return result.ok
    ? { ok: true, value: null }
    : {
        ok: false,
        code: result.error.code === "limit" ? "limit" : "failed",
        message: result.error.message,
      };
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
            return refused("Satellite can't reach this view's files yet.");
        }
      },
      onStoreChange: () => () => undefined,
    }),
    [],
  );
}
