const viewScheme = "extension:";

function parsed(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

export function isViewLoad(
  target: string,
  fromWindow: boolean,
  isServed: (id: string) => boolean,
): boolean {
  const url = parsed(target);
  return (
    fromWindow &&
    url?.protocol === viewScheme &&
    url.host === url.hostname &&
    isServed(url.hostname)
  );
}

export function leavesView(target: string, initiatorOrigin: string | undefined): boolean {
  if (initiatorOrigin?.startsWith(`${viewScheme}//`) !== true) return false;
  const url = parsed(target);
  return url === undefined || `${url.protocol}//${url.host}` !== initiatorOrigin;
}
