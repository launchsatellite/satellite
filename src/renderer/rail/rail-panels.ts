export const panelIds = [
  "cloud",
  "ready",
  "changes",
  "worktrees",
  "running",
  "commits",
  "files",
] as const;
export type PanelId = (typeof panelIds)[number];

const usual: ReadonlySet<PanelId> = new Set(["ready", "changes", "files"]);
const calmMain: ReadonlySet<PanelId> = new Set(["worktrees", "commits", "files"]);

export function openByDefault(main: boolean, changed: boolean): ReadonlySet<PanelId> {
  return main && !changed ? calmMain : usual;
}

export function panelHeaderId(id: PanelId): string {
  return `panel-${id}`;
}

export function panelAfter(id: PanelId, shown: readonly PanelId[]): PanelId | undefined {
  return panelIds.slice(panelIds.indexOf(id)).find((next) => shown.includes(next));
}
