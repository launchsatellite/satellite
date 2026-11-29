import { readProcessTable } from "./process-table.ts";
import { spawnPty } from "./pty.ts";
import { createTerminalHost } from "./terminal-host.ts";

const parent = process.parentPort;
const receive = createTerminalHost({
  post: (news) => {
    parent.postMessage(news);
  },
  spawn: spawnPty,
  readTable: readProcessTable,
});

parent.on("message", ({ data }) => {
  receive(data);
});
parent.postMessage({ kind: "ready" });
