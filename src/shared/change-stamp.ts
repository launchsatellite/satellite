interface StampedSides {
  original: string;
  modified: string;
}

export function changeStamp(letter: string, original: string | null, modified: string): string {
  return `${letter}:${original ?? "new"}:${modified}`;
}

export function stampedSides(stamp: string): StampedSides {
  const [, original = "", ...modified] = stamp.split(":");
  return { original, modified: modified.join(":") };
}
