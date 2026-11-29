export function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

export function byFolder(a: string, b: string): number {
  const folderA = folderOf(a);
  const folderB = folderOf(b);
  if (folderA !== folderB) return folderA < folderB ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
