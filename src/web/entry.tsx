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
Object.defineProperty(window, "satellite", { value: createWebBridge(follower) });
const follow = () => {
  follower.seen(!document.hidden);
};
document.addEventListener("visibilitychange", follow);
follow();

createRoot(rootElement).render(
  <StrictMode>
    <WebPage follower={follower} />
  </StrictMode>,
);
