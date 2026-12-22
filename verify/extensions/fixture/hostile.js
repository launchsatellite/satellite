const log = document.getElementById("log");
const report = {};

function line(key, text) {
  report[key] = text;
  const item = document.createElement("li");
  item.dataset.line = key;
  item.textContent = `${key} ${text}`;
  log.append(item);
}

const violations = new Set();
document.addEventListener("securitypolicyviolation", (event) => {
  violations.add(event.blockedURI);
});

async function probe(key, address) {
  try {
    const response = await fetch(address);
    line(key, `allowed ${response.status}`);
  } catch {
    await new Promise((settle) => setTimeout(settle, 200));
    const url = new URL(address);
    const named = [address, url.origin, url.protocol.slice(0, -1)];
    const refused = named.some((each) => violations.has(each));
    line(key, refused ? "blocked by-policy" : `blocked elsewhere ${[...violations].join(" ")}`);
  }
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

async function askForLookups() {
  const link = document.createElement("link");
  link.rel = "dns-prefetch";
  link.href = "https://view-prefetch.invalid/";
  document.head.append(link);
  const frame = document.createElement("iframe");
  frame.srcdoc = '<link rel="dns-prefetch" href="https://view-frame.invalid/">';
  document.body.append(frame);
  const server = "turn:view-turn.invalid:3478?transport=tcp";
  const near = new RTCPeerConnection({
    iceServers: [{ urls: server, username: "hostile", credential: "hostile" }],
  });
  const far = new RTCPeerConnection();
  near.createDataChannel("hostile");
  await near.setLocalDescription(await near.createOffer());
  await far.setRemoteDescription(near.localDescription);
  await far.setLocalDescription(await far.createAnswer());
  await near.setRemoteDescription(far.localDescription);
  const candidate = "candidate:1 1 udp 2113937151 view-peer.invalid 5000 typ host";
  await near.addIceCandidate({ candidate, sdpMid: "0", sdpMLineIndex: 0 });
}

async function start() {
  await probe("fetch-remote", "https://example.com/");
  await probe("fetch-loopback", "http://127.0.0.1:9/");
  await probe("fetch-app", "app://satellite/index.html");
  await probe("fetch-other-extension", "extension://other.extension/satellite-extension.json");
  await attempt("fetch-own", () => fetch("satellite-extension.json").then((r) => r.status));
  await attempt("parent-document", () => window.parent.document.title);
  await attempt("top-navigation", () => {
    window.top.location.href = "https://example.com/";
    return "asked";
  });
  line("open-window", window.open("https://example.com/") === null ? "blocked null" : "allowed");
  await attempt("lookups", askForLookups);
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
