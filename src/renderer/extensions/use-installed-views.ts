import { useEffect, useRef, useState } from "react";
import type { BridgeResponse } from "../../shared/bridge-contract.ts";
import type { ViewContext } from "../../shared/extensions/view-messages.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";

export interface InstalledView {
  key: string;
  testKey: string;
  extensionId: string;
  viewId: string;
  title: string;
  place: "rail" | "tab";
  page: string;
  helper: boolean;
  version: string;
}

type ExtensionList = BridgeResponse<"extensions.set-on">["extensions"];

export function viewKey(extensionId: string, viewId: string): string {
  return `${extensionId}/${viewId}`;
}

export function viewTestKey(extensionId: string, viewId: string): string {
  return `${extensionId.replaceAll(".", "_")}__${viewId}`;
}

function viewsOf(extensions: ExtensionList): InstalledView[] {
  return extensions.flatMap((extension) =>
    extension.on && extension.available
      ? extension.views.map((view) => ({
          key: viewKey(extension.id, view.id),
          testKey: viewTestKey(extension.id, view.id),
          extensionId: extension.id,
          viewId: view.id,
          title: view.title,
          place: view.in,
          page: view.page,
          helper: extension.helper,
          version: extension.version,
        }))
      : [],
  );
}

export function useInstalledViews(): readonly InstalledView[] {
  const [views, setViews] = useState<readonly InstalledView[]>([]);
  useEffect(() => {
    const stop = subscribe("extensions.changed", ({ extensions }) => {
      setViews(viewsOf(extensions));
    });
    void invoke("extensions.list", {}).then((result) => {
      if (result.ok) setViews(viewsOf(result.value.extensions));
    });
    return stop;
  }, []);
  return views;
}

export function useWatchedViews(extensionIds: readonly string[], context: ViewContext): void {
  const ids = [...new Set(extensionIds)].sort().join(" ");
  const latest = useRef(context);
  useEffect(() => {
    latest.current = context;
  });
  const contextText = JSON.stringify(context);
  useEffect(() => {
    void invoke("extensions.watch", {
      ids: ids === "" ? [] : ids.split(" "),
      context: latest.current,
    });
  }, [ids, contextText]);
}
