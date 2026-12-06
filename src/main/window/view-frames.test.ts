import { describe, expect, it } from "vitest";
import { isViewLoad, leavesView } from "./view-frames.ts";

const served = (id: string) => id === "acme.issues";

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
  it("cancels anything a view asks for outside its own origin", () => {
    const view = "extension://acme.issues";
    for (const url of [
      "https://example.com/",
      "http://127.0.0.1:8080/",
      "ws://localhost:1/",
      "wss://example.com/",
      "app://satellite/index.html",
      "extension://acme.other/index.html",
      "file:///etc/passwd",
    ]) {
      expect(leavesView(url, view), url).toBe(true);
    }
    expect(leavesView("extension://acme.issues/app.js", view)).toBe(false);
  });

  it("leaves the window's own requests alone", () => {
    expect(leavesView("https://example.com/", "app://satellite")).toBe(false);
    expect(leavesView("https://example.com/", undefined)).toBe(false);
  });
});
