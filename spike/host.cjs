const pty = require("node-pty");
const port = process.parentPort;
port.on("message", ({ data }) => {
  if (data.kind === "ping") return port.postMessage({ kind: "pong" });
  if (data.kind === "start") {
    const one = pty.spawn(data.file, data.args, {
      cols: 80,
      rows: 24,
      cwd: data.cwd,
      env: data.env,
    });
    one.onData(() => {});
    one.onExit((exit) => port.postMessage({ kind: "exit", exit }));
    return undefined;
  }
  if (data.kind === "freeze") {
    port.postMessage({ kind: "freezing" });
    setTimeout(() => {
      for (;;);
    }, 50);
    return undefined;
  }
  if (data.kind === "abort") process.abort();
  if (data.kind === "crash") {
    if (typeof process.crash !== "function") return port.postMessage({ kind: "no-crash" });
    process.crash();
  }
  return undefined;
});
