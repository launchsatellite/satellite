import { describe, expect, it } from "vitest";
import { settleForQuit, type QuitParts } from "./quit-settle.ts";

describe("settleForQuit", () => {
  it("stops notifications and the folder watcher before any session ends", async () => {
    const calls: string[] = [];
    const work = (name: string) => () => {
      calls.push(name);
      return Promise.resolve();
    };
    const parts: QuitParts = {
      notices: {
        stop: () => {
          calls.push("stop");
        },
      },
      watch: {
        stop: () => {
          calls.push("watch");
        },
      },
      changes: { stopAll: work("changes") },
      cloud: { stopAll: work("cloud") },
      clone: { stop: work("clone") },
      files: { stopAll: work("files") },
      pullRequests: { stopAll: work("pullRequests") },
      terminals: { closeAll: work("closeAll") },
      last: { flush: work("last") },
      agents: { flush: work("agents") },
      extensions: { hideViews: () => Promise.resolve(), flush: () => Promise.resolve() },
      interfaceFile: { flush: work("interface") },
      looks: { flush: work("looks") },
      workspaces: { stopAll: work("workspaces") },
      profiles: { flush: work("profiles") },
      projects: { flush: work("projects") },
      recorder: { flush: work("recorder") },
    };
    await settleForQuit(parts, 1000);
    expect(calls.slice(0, 2)).toEqual(["stop", "watch"]);
    expect(calls).toHaveLength(16);
  });

  it("waits for the recorded notification lines once every session ended, within the bound", async () => {
    const calls: string[] = [];
    let endSessions: () => void = () => undefined;
    const parts: QuitParts = {
      notices: { stop: () => undefined },
      watch: { stop: () => undefined },
      changes: { stopAll: () => Promise.resolve() },
      cloud: { stopAll: () => Promise.resolve() },
      clone: { stop: () => Promise.resolve() },
      files: { stopAll: () => Promise.resolve() },
      pullRequests: { stopAll: () => Promise.resolve() },
      terminals: {
        closeAll: () =>
          new Promise<void>((resolve) => {
            endSessions = () => {
              calls.push("ended");
              resolve();
            };
          }),
      },
      last: {
        flush: () => {
          calls.push("saved");
          return Promise.resolve();
        },
      },
      agents: { flush: () => Promise.resolve() },
      extensions: { hideViews: () => Promise.resolve(), flush: () => Promise.resolve() },
      interfaceFile: { flush: () => Promise.resolve() },
      looks: { flush: () => Promise.resolve() },
      workspaces: { stopAll: () => Promise.resolve() },
      profiles: { flush: () => Promise.resolve() },
      projects: { flush: () => Promise.resolve() },
      recorder: {
        flush: () => {
          calls.push("recorded");
          return new Promise<void>(() => undefined);
        },
      },
    };
    const settled = settleForQuit(parts, 50);
    await Promise.resolve();
    endSessions();
    await settled;
    expect(calls).toEqual(["ended", "recorded", "saved"]);
  });
});
