const controls = /(?![\t\n\r])\p{Cc}/gu;
const lineBreak = /\r\n|\r|\n/u;

export const checkedPasteChars = 20_000;

export function pastedText(text: string): string {
  return text.replace(controls, "");
}

export function pastedLines(text: string): string[] {
  return text.split(lineBreak);
}

export function shellPaste(text: string, bracketed: boolean): { text: string; asks: boolean } {
  const cleaned = pastedText(text);
  if (bracketed) return { text: cleaned, asks: false };
  const unsent = cleaned.replace(/[\r\n]+$/u, "");
  return { text: unsent, asks: lineBreak.test(unsent) };
}
