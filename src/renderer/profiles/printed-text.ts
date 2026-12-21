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
  let text = "";
  for (let row = 0; row < normal.length; row += 1) {
    const line = normal.getLine(row);
    if (line !== undefined) {
      text += `${line.isWrapped ? "" : "\n"}${line.translateToString(true)}`;
    }
  }
  return text;
}
