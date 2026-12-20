import "./no-eval.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createCopyFollower } from "./copy-follower.ts";
import { webApi } from "./web-api-client.ts";
import { createWebBridge } from "./web-bridge.ts";
import { WebPage } from "./web-page.tsx";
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
document.addEventListener("visibilitychange", follow);
follow();

createRoot(rootElement).render(
  <StrictMode>
    <WebPage follower={follower} />
  </StrictMode>,
);
