import { app, webFrameMain, type Session, type WebFrameMain } from "electron";
import { viewClipboardAllowed } from "../platform/clipboard.ts";
import { isViewLoad, isViewPage, leavesView, startedByWindow } from "./view-frames.ts";

const unreachableProxy = "http://127.0.0.1:0";
const loadingViews = new Map<number, string>();

function viewAddress(frame: WebFrameMain | null | undefined): string | undefined {
  if (frame === null || frame === undefined) return undefined;
  return frame.url === "" ? loadingViews.get(frame.frameTreeNodeId) : frame.url;
}

function isEntryReload(target: string, entry: URL): boolean {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  return (
    url.protocol === entry.protocol && url.host === entry.host && url.pathname === entry.pathname
  );
}

export async function hardenSession(
  session: Session,
  entryUrl: string,
  isServed: (id: string) => boolean,
): Promise<void> {
  session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    if (
      permission !== "clipboard-sanitized-write" ||
      !isViewPage(details.requestingUrl, isServed)
    ) {
      callback(false);
      return;
    }
    void viewClipboardAllowed(details.requestingUrl).then(callback, () => {
      callback(false);
    });
  });
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.setDisplayMediaRequestHandler((_request, callback) => {
    callback({});
  });
  const entry = new URL(entryUrl);
  const devServer = entry.protocol === "http:" ? [entry.host] : [];
  await session.setProxy({
    mode: "fixed_servers",
    proxyRules: unreachableProxy,
    proxyBypassRules: ["<-loopback>", ...devServer].join(","),
  });
  session.on("will-download", (event) => {
    event.preventDefault();
  });
  session.webRequest.onBeforeRequest(({ url, initiatorOrigin, frame }, callback) => {
    callback({ cancel: leavesView(url, initiatorOrigin, viewAddress(frame)) });
  });
}

export function hardenWebContents(entryUrl: string, isServed: (id: string) => boolean): void {
  const entry = new URL(entryUrl);
  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-navigate", (event) => {
      if (!isEntryReload(event.url, entry) || !startedByWindow(event.initiator)) {
        event.preventDefault();
      }
    });
    contents.on("will-frame-navigate", (event) => {
      const allowed = event.isMainFrame
        ? isEntryReload(event.url, entry) && startedByWindow(event.initiator)
        : isViewLoad(event.url, event.initiator?.parent === null, event.frame?.url, isServed);
      if (!allowed) event.preventDefault();
      else if (!event.isMainFrame && event.frame !== null) {
        loadingViews.set(event.frame.frameTreeNodeId, event.url);
      }
    });
    contents.on("did-frame-navigate", (_event, _url, _code, _status, isMainFrame, process, id) => {
      const frame = isMainFrame ? undefined : webFrameMain.fromId(process, id);
      if (frame !== undefined) loadingViews.delete(frame.frameTreeNodeId);
    });
    contents.on("will-attach-webview", (event) => {
      event.preventDefault();
    });
    contents.on("select-bluetooth-device", (event, _devices, callback) => {
      event.preventDefault();
      callback("");
    });
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  });
}
