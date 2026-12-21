import { z } from "zod";
import { deckId } from "../cloud/cloud-copy.ts";
import { githubRepository } from "../shared/extensions/official.ts";
import { workspaceKey, type WorkspaceKey } from "../shared/bridge-contract.ts";

export type WebPlace =
  | { readonly page: "copies" }
  | { readonly page: (typeof namedPages)[number] }
  | { readonly page: "copy-settings"; readonly copy: string }
  | { readonly page: "copy"; readonly copy: string; readonly workspace: WorkspaceKey };
export type WebPlaces = ReturnType<typeof createWebPlaces>;
interface Browser {
  readonly location: Pick<Location, "hash" | "pathname" | "search">;
  readonly history: Pick<History, "state" | "pushState" | "replaceState" | "back">;
  readonly addEventListener: (type: "popstate", listener: () => void) => void;
}

const namedPages = ["inbox", "add", "settings"] as const;
const namedPage = z.enum(namedPages);
const copyId = z.uuid();
const settingsEnd = "/settings";
const kept = z.object({
  workspace: workspaceKey.catch("main"),
  hasBefore: z.boolean().catch(false),
  isCovered: z.boolean().catch(false),
  adding: z
    .union([githubRepository, z.literal(deckId)])
    .nullable()
    .catch(null),
});
const nothingKept = {
  workspace: "main",
  hasBefore: false,
  isCovered: false,
  adding: null,
} as const;
const copies: WebPlace = { page: "copies" };

export function placeIn(hash: string, workspace: WorkspaceKey): WebPlace {
  const said = hash.replace(/^#/, "");
  const { data: page } = namedPage.safeParse(said);
  if (page !== undefined) return { page };
  const isSettings = said.endsWith(settingsEnd);
  const { data: copy } = copyId.safeParse(isSettings ? said.slice(0, -settingsEnd.length) : said);
  if (copy === undefined) return copies;
  return isSettings ? { page: "copy-settings", copy } : { page: "copy", copy, workspace };
}

function hashOf(place: WebPlace): string {
  if (place.page === "copies") return "";
  if (place.page === "copy-settings") return `#${place.copy}/settings`;
  return place.page === "copy" ? `#${place.copy}` : `#${place.page}`;
}

export function createWebPlaces(browser: Browser, last: string | null) {
  const { location, history } = browser;
  const listeners = new Set<() => void>();
  const keptNow = () => kept.safeParse(history.state).data ?? nothingKept;
  const placeNow = () => placeIn(location.hash, keptNow().workspace);
  let place = placeNow();

  const show = () => {
    place = placeNow();
    for (const listener of listeners) listener();
  };

  const write = (next: WebPlace, isNew: boolean, isCovered = false) => {
    const workspace = next.page === "copy" ? next.workspace : "main";
    const state = { workspace, hasBefore: isNew || keptNow().hasBefore, isCovered };
    const address = `${location.pathname}${location.search}${hashOf(next)}`;
    if (isNew) history.pushState(state, "", address);
    else history.replaceState(state, "", address);
    show();
  };

  if (location.hash === "" && last !== null && history.state === null) {
    write({ page: "copy", copy: last, workspace: "main" }, false);
  }
  let isCovering = false;
  let isLeaving = false;
  const heed = () => {
    const wasLeaving = isLeaving;
    isLeaving = false;
    if (wasLeaving && isCovering && !keptNow().isCovered) {
      write(place, true, true);
      return;
    }
    if (keptNow().isCovered && !isCovering) {
      history.back();
      return;
    }
    show();
    const isUnread = place.page === "copies" && location.hash !== "";
    if (isUnread || history.state === null) write(place, false);
  };
  heed();
  browser.addEventListener("popstate", heed);

  return {
    read: (): WebPlace => place,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    go: (next: WebPlace) => {
      const isSame =
        hashOf(next) === hashOf(place) &&
        (next.page !== "copy" || place.page !== "copy" || next.workspace === place.workspace);
      if (!isSame) write(next, !keptNow().isCovered);
    },
    isCovered: () => keptNow().isCovered,
    cover: () => {
      isCovering = true;
      if (!keptNow().isCovered) write(place, true, true);
    },
    uncover: () => {
      isCovering = false;
      if (!keptNow().isCovered) return;
      isLeaving = true;
      history.back();
    },
    swap: (next: WebPlace) => {
      write(next, false);
    },
    adding: () => keptNow().adding,
    keepAdding: (adding: string | null) => {
      const address = `${location.pathname}${location.search}${hashOf(place)}`;
      history.replaceState({ ...keptNow(), adding }, "", address);
    },
    back: () => {
      if (keptNow().hasBefore) history.back();
      else write(copies, false);
    },
    replace: (next: WebPlace) => {
      write(next, false);
    },
    forget: () => {
      write(copies, false);
    },
  };
}
