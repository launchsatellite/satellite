interface PrintedRow {
  readonly isWrapped: boolean;
  translateToString: (trimRight: boolean) => string;
}

interface PrintedScreen {
  readonly buffer: {
    readonly normal: { readonly length: number; getLine: (row: number) => PrintedRow | undefined };
  };
}

export function printedIn({ buffer: { normal } }: PrintedScreen): string {
  const lines: string[] = [];
  for (let row = 0; row < normal.length; row += 1) {
    const line = normal.getLine(row);
    if (line === undefined) continue;
    const text = line.translateToString(false);
    if (line.isWrapped && lines.length > 0) lines.push(`${lines.pop() ?? ""}${text}`);
    else lines.push(text);
  }
  return lines.map((line) => `\n${line.trimEnd()}`).join("");
}
