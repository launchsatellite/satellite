import type { ZoomStep } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import type { Command } from "../commands/command-registry.ts";
import { keyboardPlatform } from "../commands/shortcuts.ts";

function zoom(step: ZoomStep): () => void {
  return () => {
    void invoke("window.zoom", { step });
  };
}

export const zoomCommands: readonly Command[] = [
  {
    id: "window.zoom-in",
    title: "Zoom in",
    shortcut: { key: "+", ctrlAlone: true },
    available: true,
    run: zoom("in"),
  },
  {
    id: "window.zoom-out",
    title: "Zoom out",
    shortcut: { key: "-", ctrlAlone: true },
    available: true,
    run: zoom("out"),
  },
  {
    id: "window.actual-size",
    title: "Actual size",
    shortcut: keyboardPlatform() === "mac" ? undefined : { key: "0", ctrlAlone: true },
    available: true,
    run: zoom("actual"),
  },
];
