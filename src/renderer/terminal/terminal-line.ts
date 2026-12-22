import { subscribe } from "../bridge/bridge-client.ts";

export const reconnecting = "Reconnecting. What you type now isn't sent.";

export function followLine(
  terminalId: string,
  onLine: (line: { readonly open: boolean; readonly dropped: boolean }) => void,
): () => void {
  let hasOpened = false;
  return subscribe("terminal.line", ({ id, open }) => {
    if (id !== terminalId) return;
    hasOpened ||= open;
    onLine({ open, dropped: hasOpened && !open });
  });
}
