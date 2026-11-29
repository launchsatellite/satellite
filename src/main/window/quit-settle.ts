import { setTimeout as delay } from "node:timers/promises";

export interface QuitParts {
  changes: { stopAll(): Promise<void> };
  files: { stopAll(): Promise<void> };
  pullRequests: { stopAll(): Promise<void> };
  notices: { stop(): void };
  watch: { stop(): void };
  terminals: { closeAll(): Promise<void> };
  last: { flush(): Promise<void> };
  interfaceFile: { flush(): Promise<void> };
  workspaces: { stopAll(): Promise<void> };
  projects: { flush(): Promise<void> };
  recorder: { flush(): Promise<void> };
}

export async function settleForQuit(parts: QuitParts | undefined, boundMs: number): Promise<void> {
  if (parts === undefined) return;
  parts.notices.stop();
  parts.watch.stop();
  const began = performance.now();
  const at = () => `${String(Math.round(performance.now() - began))}ms`;
  const noted = <T>(name: string, work: Promise<T>): Promise<T> => {
    work.then(
      () => {
        console.error(`probe ${name} done ${at()}`);
      },
      (error: unknown) => {
        console.error(`probe ${name} rejected ${at()}`, error);
      },
    );
    return work;
  };
  console.error(`probe settle began, bound ${String(boundMs)}`);
  const bounded = (work: Promise<unknown>) =>
    Promise.race([
      work,
      delay(boundMs).then(() => {
        console.error(`probe bound hit ${at()}`);
      }),
    ]);
  await Promise.all([
    bounded(
      Promise.all([
        noted("terminals", parts.terminals.closeAll()).then(() => parts.recorder.flush()),
        noted("last", parts.last.flush()),
        noted("interface", parts.interfaceFile.flush()),
      ]),
    ),
    noted("workspaces", parts.workspaces.stopAll()).then(() => bounded(parts.projects.flush())),
    bounded(noted("changes", parts.changes.stopAll())),
    bounded(noted("files", parts.files.stopAll())),
    bounded(noted("pull requests", parts.pullRequests.stopAll())),
  ]);
}
