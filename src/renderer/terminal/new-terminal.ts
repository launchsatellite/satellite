import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { codeType } from "../ui/code-type.ts";
import { terminalTheme } from "./terminal-theme.ts";

type Follow = (event: MouseEvent, text: string) => void;

export function newTerminal(follow?: Follow): { terminal: Terminal; fit: FitAddon } {
  const terminal = new Terminal({
    fontFamily: codeType.fontFamily,
    fontSize: codeType.fontSize,
    lineHeight: codeType.terminalLineHeight,
    minimumContrastRatio: 4.5,
    rescaleOverlappingGlyphs: true,
    scrollback: 5000,
    allowProposedApi: true,
    theme: terminalTheme(),
    ...(follow === undefined
      ? {}
      : {
          linkHandler: {
            activate: (event: MouseEvent, text: string) => {
              follow(event, text);
            },
          },
        }),
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.loadAddon(new Unicode11Addon());
  if (follow !== undefined) {
    terminal.loadAddon(
      new WebLinksAddon((event, text) => {
        follow(event, text);
      }),
    );
  }
  terminal.unicode.activeVersion = "11";
  return { terminal, fit };
}
