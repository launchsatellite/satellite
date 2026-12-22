const versionLimit = 200;

export function atLeast(version: string, minimum: readonly number[]): boolean {
  const parts = version.split(".").map(Number);
  const index = minimum.findIndex((part, at) => (parts[at] ?? 0) !== part);
  return index === -1 || (parts[index] ?? 0) > (minimum[index] ?? 0);
}

export function versionNumber(line: string): string {
  return (/\d+(?:\.\d+)+/.exec(line)?.[0] ?? "").slice(0, versionLimit);
}
