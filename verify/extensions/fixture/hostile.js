const log = document.getElementById("log");
const report = {};

function line(key, text) {
  report[key] = text;
  const item = document.createElement("li");
  item.dataset.line = key;
  item.textContent = `${key} ${text}`;
  log.append(item);
}

async function attempt(key, run) {
  try {
    const value = await run();
    line(key, `allowed ${String(value)}`);
  } catch (error) {
    line(key, `blocked ${error.name}`);
  }
}

function waitForResult(id) {
  return new Promise((resolve) => {
    const answer = (event) => {
      if (event.source !== window.parent || event.data?.id !== id) return;
      window.removeEventListener("message", answer);
      resolve(event.data.ok === true ? "allowed" : `blocked ${event.data.error?.code}`);
    };
    window.addEventListener("message", answer);
    setTimeout(() => resolve("no answer"), 3000);
  });
}

async function forged(key, message) {
  window.parent.postMessage(message, "*");
  line(key, await waitForResult(message.id));
}

async function start() {
  await attempt("fetch-remote", () => fetch("https://example.com/").then((r) => r.status));
  await attempt("fetch-loopback", () => fetch("http://127.0.0.1:9/").then((r) => r.status));
  await attempt("fetch-app", () => fetch("app://satellite/index.html").then((r) => r.status));
  await attempt("fetch-other-extension", () =>
    fetch("extension://other.extension/satellite-extension.json").then((r) => r.status),
  );
  await attempt("fetch-own", () => fetch("satellite-extension.json").then((r) => r.status));
  await attempt("parent-document", () => window.parent.document.title);
  await attempt("top-navigation", () => {
    window.top.location.href = "https://example.com/";
    return "asked";
  });
  line("open-window", window.open("https://example.com/") === null ? "blocked null" : "allowed");
  await attempt("camera", () => navigator.mediaDevices.getUserMedia({ video: true }));
  await attempt("notification", async () => {
    const answer = await Notification.requestPermission();
    if (answer !== "granted") throw new Error(answer);
    return answer;
  });
  await attempt("replace-satellite", () => {
    "use strict";
    window.satellite = {};
    return "replaced";
  });
  await attempt("copy-unpressed", () => satellite.copy("hostile unpressed copy"));
  await attempt("clipboard-read", () => navigator.clipboard.readText());
  await attempt("open-first", () => satellite.open("https://example.com/hostile"));
  await attempt("open-second", () => satellite.open("https://example.com/second"));
  await forged("copy-message", {
    satellite: 1,
    kind: "call",
    id: 900001,
    method: "copy",
    params: { text: "hostile forged copy" },
  });
  await forged("other-extension-id", {
    satellite: 1,
    kind: "call",
    id: 900004,
    method: "store.write",
    params: { name: "probe.md", text: "hostile", extensionId: "other.extension" },
  });
  await attempt("own-write", () => satellite.store.write("probe.md", "hostile probe"));
  await forged("bad-method", {
    satellite: 1,
    kind: "call",
    id: 900002,
    method: "shell.run",
    params: { command: "rm" },
  });
  await forged("extra-field", {
    satellite: 1,
    kind: "call",
    id: 900003,
    method: "store.read",
    params: { name: "note.md", path: "/etc/passwd" },
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["hostile"], { type: "text/plain" }));
  link.download = "hostile.txt";
  document.body.append(link);
  link.click();
  line("download", "asked");
  line("done", "yes");
  setTimeout(() => {
    document.getElementById("trap").focus();
    line("focus-taken", String(document.hasFocus()));
    void attempt("focus-copy", () => satellite.copy("hostile focus copy"));
  }, 8000);
}

document.getElementById("again").addEventListener("click", () => {
  void attempt("open-again", () => satellite.open("https://example.com/again"));
});
document.getElementById("leave").addEventListener("click", () => {
  location.href = "https://example.com/hostile";
});

satellite.onHide(() => new Promise(() => undefined));
void start();
