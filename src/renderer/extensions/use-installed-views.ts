import { useEffect, useState } from "react";
import type { BridgeResponse } from "../../shared/bridge-contract.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";

export interface InstalledView {
  key: string;
  testKey: string;
  extensionId: string;
  viewId: string;
  title: string;
  place: "rail" | "tab";
  page: string;
}

type ExtensionList = BridgeResponse<"extensions.set-on">["extensions"];

export function viewKey(extensionId: string, viewId: string): string {
  return `${extensionId}/${viewId}`;
}

export function viewTestKey(extensionId: string, viewId: string): string {
  return `${extensionId.replaceAll(".", "-")}-${viewId}`;
}

function viewsOf(extensions: ExtensionList): InstalledView[] {
  const seen = new Set<string>();
  return extensions.flatMap((extension) =>
    extension.on && extension.available
      ? extension.views.flatMap((view) => {
          const testKey = viewTestKey(extension.id, view.id);
          if (seen.has(testKey)) return [];
          seen.add(testKey);
          return [
            {
              key: viewKey(extension.id, view.id),
              testKey,
              extensionId: extension.id,
              viewId: view.id,
              title: view.title,
              place: view.in,
              page: view.page,
            },
          ];
        })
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

export function useWatchedViews(extensionIds: readonly string[]): void {
  const ids = [...new Set(extensionIds)].sort().join(" ");
  useEffect(() => {
    void invoke("extensions.watch", { ids: ids === "" ? [] : ids.split(" ") });
  }, [ids]);
}
