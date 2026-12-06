import { copyText } from "../platform/clipboard.ts";
import { BridgeFailure, type BridgeHandlers } from "../bridge/registry.ts";

const copyGapMs = 500;

export function extensionCopyHandlers(): Pick<BridgeHandlers, "extensions.copy"> {
  let lastCopy = Number.NEGATIVE_INFINITY;
  return {
    "extensions.copy": async ({ text }) => {
      const now = performance.now();
      if (now - lastCopy < copyGapMs) {
        throw new BridgeFailure(
          "limit",
          "Satellite copies one thing at a time. Try again in a moment.",
        );
      }
      lastCopy = now;
      try {
        await copyText(text);
      } catch (error) {
        console.error("A view's text could not be copied", error);
        throw new BridgeFailure("failed", "Satellite couldn't copy that.");
      }
      return {};
    },
  };
}
