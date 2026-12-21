import { describe, expect, it, vi } from "vitest";
import { createWebPlaces, placeIn, type WebPlace } from "./web-places.ts";

const id = "0b6f2d0e-6a3c-4c1e-9a52-0c8f5d3b7a11";
const worktree = "3c9d7a42-5e18-4b6f-8d21-7f0a9b4c6e52";

function browserAt(hash: string, state: unknown = null, isLate = false) {
  const pages = [{ hash, state, address: "" }];
  const heard = new Set<() => void>();
  const at = () => pages.at(-1) ?? { hash: "", state: null, address: "" };
  const pageOf = (next: unknown, address: string) => ({
    hash: address.includes("#") ? address.slice(address.indexOf("#")) : "",
    state: next,
    address,
  });
  const late: (() => void)[] = [];
  const step = () => {
    pages.pop();
    for (const listener of heard) listener();
  };
  const back = vi.fn(() => {
    if (isLate) late.push(step);
    else step();
  });
  const browser = {
    location: {
      pathname: "/",
      search: "?from=octocat",
      get hash() {
        return at().hash;
      },
    },
    history: {
      get state() {
        return at().state;
      },
      pushState: (next: unknown, _: string, address: string) => {
        pages.push(pageOf(next, address));
      },
      replaceState: (next: unknown, _: string, address: string) => {
        pages.splice(-1, 1, pageOf(next, address));
      },
      back,
    },
    addEventListener: (_: string, listener: () => void) => heard.add(listener),
  };
  const arrive = (page: { hash: string; state: unknown }) => {
    pages.push({ ...page, address: "" });
    for (const listener of heard) listener();
  };
  const land = () => {
    for (const one of late.splice(0)) one();
  };
  return { browser, pages, back, arrive, land };
}

describe("placeIn", () => {
  it("opens only a copy, its settings or a named page, and the list for anything else", () => {
    expect(placeIn(`#${id}`, "main")).toEqual({ page: "copy", copy: id, workspace: "main" });
    expect(placeIn("#inbox", "main")).toEqual({ page: "inbox" });
    expect(placeIn("#add", "main")).toEqual({ page: "add" });
    expect(placeIn("#settings", "main")).toEqual({ page: "settings" });
    expect(placeIn(`#${id}/settings`, "main")).toEqual({ page: "copy-settings", copy: id });
    for (const hash of [
      "#/settings",
      "#deck/settings",
      `#${id}/settings/settings`,
      "#copy-settings",
    ])
      expect(placeIn(hash, "main")).toEqual({ page: "copies" });
    for (const hash of ["", "#", "#deck", `#${id}/main`, `#${id}%20`, "#<img src=x>", "#__proto__"])
      expect(placeIn(hash, "main")).toEqual({ page: "copies" });
  });
});

describe("createWebPlaces", () => {
  it("walks back through the places opened, with the workspace each one showed", () => {
    const { browser, pages } = browserAt("");
    const places = createWebPlaces(browser, null);
    places.go({ page: "copy", copy: id, workspace: "main" });
    places.go({ page: "copy", copy: id, workspace: worktree });
    places.go({ page: "copy", copy: id, workspace: worktree });
    expect(pages.map(({ hash }) => hash)).toEqual(["", `#${id}`, `#${id}`]);
    expect(createWebPlaces(browser, null).read()).toMatchObject({ workspace: worktree });
    places.back();
    expect(places.read()).toEqual({ page: "copy", copy: id, workspace: "main" });
    places.back();
    expect(places.read()).toEqual({ page: "copies" });
  });

  it("keeps the address's query on every place it writes", () => {
    const { browser, pages } = browserAt("");
    const places = createWebPlaces(browser, null);
    places.go({ page: "copy", copy: id, workspace: "main" });
    places.keepAdding(null);
    places.go({ page: "inbox" });
    expect(pages.slice(1).map(({ address }) => address)).toEqual([
      `/?from=octocat#${id}`,
      "/?from=octocat#inbox",
    ]);
  });

  it("goes to the list, never out of the page, from a place opened by its address", () => {
    const { browser, pages, back } = browserAt(`#${id}`, { workspace: "../main", hasBefore: 1 });
    const places = createWebPlaces(browser, null);
    expect(places.read()).toEqual({ page: "copy", copy: id, workspace: "main" });
    places.back();
    expect(places.read()).toEqual({ page: "copies" });
    expect(back).not.toHaveBeenCalled();
    expect(pages).toHaveLength(1);
  });

  it("takes Back on a covered place as closing what covers it, and never returns to that", () => {
    const { browser, pages } = browserAt("");
    const places = createWebPlaces(browser, null);
    const main: WebPlace = { page: "copy", copy: id, workspace: "main" };
    places.go(main);
    places.cover();
    places.cover();
    expect(pages).toHaveLength(3);
    places.back();
    expect([places.read(), places.isCovered()]).toEqual([main, false]);
    places.cover();
    places.go({ ...main, workspace: worktree });
    expect(places.isCovered()).toBe(false);
    places.uncover();
    places.back();
    expect(places.read()).toEqual(main);
  });

  it("remembers what an add page waits for across a reload, and only as a name", () => {
    const { browser } = browserAt("#add");
    createWebPlaces(browser, null).keepAdding("acme/shop");
    const reloaded = createWebPlaces(browser, null);
    expect(reloaded.read()).toEqual({ page: "add" });
    expect(reloaded.adding()).toBe("acme/shop");
    reloaded.swap({ page: "copy", copy: id, workspace: "main" });
    expect(reloaded.adding()).toBeNull();
    for (const adding of ["<img src=x>", 1, { a: 1 }]) {
      expect(createWebPlaces(browserAt("#add", { adding }).browser, null).adding()).toBeNull();
    }
  });

  it("keeps a cover opened while the Back that closed the one before is still on its way", () => {
    const { browser, pages, land } = browserAt("", null, true);
    const places = createWebPlaces(browser, null);
    places.cover();
    places.uncover();
    places.cover();
    const seen: boolean[] = [];
    places.subscribe(() => seen.push(places.isCovered()));
    land();
    expect(places.isCovered()).toBe(true);
    expect(pages).toHaveLength(2);
    expect(seen).not.toContain(false);
    places.uncover();
    land();
    expect(places.isCovered()).toBe(false);
    expect(pages).toHaveLength(1);
  });

  it("steps back from a covered place reached with nothing open, after a reload or Forward", () => {
    const covered = { workspace: "main", hasBefore: true, isCovered: true };
    const reloaded = browserAt(`#${id}`, covered);
    createWebPlaces(reloaded.browser, null);
    expect(reloaded.back).toHaveBeenCalledOnce();
    const { browser, back, arrive } = browserAt("");
    const places = createWebPlaces(browser, null);
    places.go({ page: "copy", copy: id, workspace: "main" });
    arrive({ hash: `#${id}`, state: covered });
    expect(back).toHaveBeenCalledOnce();
    places.cover();
    arrive({ hash: `#${id}`, state: covered });
    expect(back).toHaveBeenCalledOnce();
  });

  it("clears an address it can't read", () => {
    const { browser, pages } = browserAt("#<img src=x>");
    expect(createWebPlaces(browser, id).read()).toEqual({ page: "copies" });
    expect(pages.map(({ hash }) => hash)).toEqual([""]);
  });

  it("stays on the list through a reload once another tab stored a copy", () => {
    const { browser } = browserAt("");
    expect(createWebPlaces(browser, null).read()).toEqual({ page: "copies" });
    expect(createWebPlaces(browser, id).read()).toEqual({ page: "copies" });
  });

  it("opens the last copy on a fresh start and leaves a list reached by Back alone", () => {
    const last = { page: "copy", copy: id, workspace: "main" };
    expect(createWebPlaces(browserAt("").browser, id).read()).toEqual(last);
    const listed = browserAt("", { workspace: "main", hasBefore: false });
    expect(createWebPlaces(listed.browser, id).read()).toEqual({ page: "copies" });
    expect(createWebPlaces(browserAt("#inbox").browser, id).read()).toEqual({ page: "inbox" });
  });
});
