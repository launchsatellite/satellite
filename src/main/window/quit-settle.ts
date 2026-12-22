import { setTimeout as delay } from "node:timers/promises";

export interface QuitParts {
  changes: { stopAll(): Promise<void> };
  cloud: { stopAll(): Promise<void> };
  clone: { stop(): Promise<void> };
  files: { stopAll(): Promise<void> };
  pullRequests: { stopAll(): Promise<void> };
  notices: { stop(): void };
  watch: { stop(): void };
  terminals: { closeAll(): Promise<void> };
  last: { flush(): Promise<void> };
  agents: { flush(): Promise<void> };
  extensions: { hideViews(boundMs: number): Promise<void>; flush(): Promise<void> };
  interfaceFile: { flush(): Promise<void> };
  looks: { flush(): Promise<void> };
  workspaces: { stopAll(): Promise<void> };
  profiles: { flush(): Promise<void> };
  projects: { flush(): Promise<void> };
  recorder: { flush(): Promise<void> };
}

const viewsHideMs = 1500;

export async function settleForQuit(parts: QuitParts | undefined, boundMs: number): Promise<void> {
  if (parts === undefined) return;
  parts.notices.stop();
  parts.watch.stop();
  const bounded = (work: Promise<unknown>) => Promise.race([work, delay(boundMs)]);
  await Promise.all([
    bounded(
      Promise.all([
        parts.terminals
          .closeAll()
          .then(() => Promise.all([parts.recorder.flush(), parts.last.flush()])),
        parts.agents.flush(),
        parts.extensions.hideViews(viewsHideMs).then(() => parts.extensions.flush()),
        parts.interfaceFile.flush(),
        parts.looks.flush(),
        parts.profiles.flush(),
      ]),
    ),
    Promise.all([parts.workspaces.stopAll(), bounded(parts.clone.stop())]).then(() =>
      bounded(parts.projects.flush()),
    ),
    bounded(parts.changes.stopAll()),
    bounded(parts.cloud.stopAll()),
    bounded(parts.files.stopAll()),
    bounded(parts.pullRequests.stopAll()),
  ]);
}
