const viewScheme = "extension:";

function parsed(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

function originOf(address: string): string | undefined {
  const url = parsed(address);
  return url === undefined ? undefined : `${url.protocol}//${url.host}`;
}

export function isViewLoad(
  target: string,
  fromWindow: boolean,
  frameUrl: string | undefined,
  isServed: (id: string) => boolean,
): boolean {
  const url = parsed(target);
  if (!fromWindow || url?.protocol !== viewScheme || url.host !== url.hostname) return false;
  const fresh = frameUrl === undefined || frameUrl === "" || frameUrl === "about:blank";
  return isServed(url.hostname) && (fresh || originOf(frameUrl) === originOf(target));
}

export function isViewPage(address: string, isServed: (id: string) => boolean): boolean {
  const url = parsed(address);
  return url?.protocol === viewScheme && url.host === url.hostname && isServed(url.hostname);
}

export function startedByWindow(
  initiator: { parent: unknown; url: string } | null | undefined,
): boolean {
  if (initiator === undefined || initiator === null) return true;
  return initiator.parent === null && parsed(initiator.url)?.protocol !== viewScheme;
}

export function leavesView(
  target: string,
  initiatorOrigin: string | undefined,
  frameUrl: string | undefined,
): boolean {
  if (initiatorOrigin?.startsWith(`${viewScheme}//`) === true) {
    return originOf(target) !== initiatorOrigin;
  }
  if (initiatorOrigin !== "null") return false;
  const view = frameUrl === undefined ? undefined : parsed(frameUrl);
  if (view?.protocol !== viewScheme) return true;
  return originOf(target) !== originOf(view.href);
}
