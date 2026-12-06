import { describe, expect, it } from "vitest";
import { isViewLoad, isViewPage, leavesView, startedByWindow } from "./view-frames.ts";

const served = (id: string) => id === "acme.issues";

describe("isViewPage", () => {
  it("names only a page of an extension that is on, so only its views may write the clipboard", () => {
    expect(isViewPage("extension://acme.issues/index.html", served)).toBe(true);
    expect(isViewPage("extension://acme.off/index.html", served)).toBe(false);
    expect(isViewPage("extension://acme.issues:1/index.html", served)).toBe(false);
    expect(isViewPage("app://satellite/index.html", served)).toBe(false);
    expect(isViewPage("https://acme.issues/", served)).toBe(false);
    expect(isViewPage("", served)).toBe(false);
  });
});

describe("isViewLoad", () => {
  it("lets the window load a view of an extension that is on into a new frame or its own", () => {
    const view = "extension://acme.issues/index.html";
    expect(isViewLoad(view, true, "", served)).toBe(true);
    expect(isViewLoad(view, true, "about:blank", served)).toBe(true);
    expect(isViewLoad(view, true, undefined, served)).toBe(true);
    expect(isViewLoad(view, true, "extension://acme.issues/other.html", served)).toBe(true);
  });

  it("refuses moving a frame from one extension's origin to another's", () => {
    const both = (id: string) => id === "acme.issues" || id === "acme.board";
    const board = "extension://acme.board/index.html";
    expect(isViewLoad(board, true, "extension://acme.issues/index.html", both)).toBe(false);
  });

  it("refuses a view navigating itself, another origin, an off extension or a port", () => {
    expect(isViewLoad("extension://acme.issues/two.html", false, "", served)).toBe(false);
    expect(isViewLoad("extension://acme.off/index.html", true, "", served)).toBe(false);
    expect(isViewLoad("extension://acme.issues:1/index.html", true, "", served)).toBe(false);
    expect(isViewLoad("https://example.com/", true, "", served)).toBe(false);
    expect(isViewLoad("app://satellite/index.html", true, "", served)).toBe(false);
    expect(isViewLoad("not a url", true, "", served)).toBe(false);
  });
});

describe("leavesView", () => {
  it("cancels anything an opaque view asks for outside its own folder's origin", () => {
    const frame = "extension://acme.issues/index.html";
    for (const url of [
      "https://example.com/",
      "http://127.0.0.1:8080/",
      "ws://localhost:1/",
      "wss://example.com/",
      "app://satellite/index.html",
      "extension://acme.other/index.html",
      "file:///etc/passwd",
    ]) {
      expect(leavesView(url, "null", frame), url).toBe(true);
      expect(leavesView(url, "extension://acme.issues", undefined), url).toBe(true);
    }
    expect(leavesView("extension://acme.issues/app.js", "null", frame)).toBe(false);
  });

  it("cancels an opaque request whose frame is gone or isn't a view", () => {
    expect(leavesView("extension://acme.issues/app.js", "null", undefined)).toBe(true);
    expect(leavesView("https://example.com/", "null", "app://satellite/index.html")).toBe(true);
  });

  it("leaves the window's own requests alone", () => {
    expect(leavesView("https://example.com/", "app://satellite", undefined)).toBe(false);
    expect(leavesView("https://example.com/", undefined, undefined)).toBe(false);
  });
});

describe("startedByWindow", () => {
  it("takes the window's top frame or the browser itself, never a view", () => {
    expect(startedByWindow(undefined)).toBe(true);
    expect(startedByWindow(null)).toBe(true);
    expect(startedByWindow({ parent: null, url: "app://satellite/index.html" })).toBe(true);
    expect(startedByWindow({ parent: {}, url: "extension://acme.issues/index.html" })).toBe(false);
    expect(startedByWindow({ parent: null, url: "extension://acme.issues/index.html" })).toBe(
      false,
    );
  });
});
