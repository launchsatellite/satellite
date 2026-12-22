import "./no-eval.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { openLinksOnPlainClick } from "../renderer/terminal/terminal-keys.ts";
import { createCopyFollower } from "./copy-follower.ts";
import { webApi } from "./web-api-client.ts";
import { createWebBridge } from "./web-bridge.ts";
import { readInterface } from "./web-interface.ts";
import { WebPage } from "./web-page.tsx";
import { followTerminalTouches } from "./terminal-touch.ts";
import { phone } from "./use-back-closes.ts";
import { createWebPlaces } from "./web-places.ts";
import { showWebTheme } from "./web-theme.ts";
import "./web.css";

const rootElement = document.getElementById("root");
if (rootElement === null) throw new Error("The root element is missing from index.html");

const follower = createCopyFollower(webApi);
const { bridge, seen } = createWebBridge(
  follower,
  webApi,
  (address) => new WebSocket(address),
  (address) => {
    window.open(address, "_blank", "noopener,noreferrer");
  },
  Object.hasOwn(window, "satelliteIsDriven"),
);
Object.defineProperty(window, "satellite", { value: bridge });
const follow = () => {
  follower.seen(!document.hidden);
  seen(!document.hidden);
};
const { copy, theme } = readInterface(() => window.localStorage);
showWebTheme(theme);
const places = createWebPlaces(window, matchMedia(phone).matches ? null : copy);
followTerminalTouches(document);
openLinksOnPlainClick(() => matchMedia("(pointer: coarse)").matches);
document.addEventListener("visibilitychange", follow);
window.addEventListener("online", () => {
  follower.online();
  if (!document.hidden) seen(true);
});
follow();

createRoot(rootElement).render(
  <StrictMode>
    <WebPage follower={follower} places={places} />
  </StrictMode>,
);
