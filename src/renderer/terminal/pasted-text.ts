const controls = /(?![\t\n\r])\p{Cc}/gu;
const lineBreak = /\r\n|\r|\n/u;

export const checkedPasteChars = 20_000;
export const longPaste =
  "That is too much text to check before the terminal could run it. Save it to a file instead.";
export const endedPaste = "That terminal ended, so nothing was pasted.";

export function pastedText(text: string): string {
  return text.replace(controls, "");
}

export function pastedLines(text: string): string[] {
  return text.split(lineBreak);
}

export function shellPaste(text: string): { text: string; asks: boolean } {
  const unsent = pastedText(text).replace(/[\r\n]+$/u, "");
  return { text: unsent, asks: /[^\x20-\x7e]/u.test(unsent) };
}
