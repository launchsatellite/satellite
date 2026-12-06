import { useState } from "react";

export interface InstalledView {
  key: string;
  testKey: string;
  extensionId: string;
  viewId: string;
  title: string;
  place: "rail" | "tab";
  page: string;
}

export function viewKey(extensionId: string, viewId: string): string {
  return `${extensionId}/${viewId}`;
}

export function viewTestKey(extensionId: string, viewId: string): string {
  return `${extensionId.replaceAll(".", "-")}-${viewId}`;
}

export function useInstalledViews(): readonly InstalledView[] {
  const [views] = useState<readonly InstalledView[]>([]);
  return views;
}
