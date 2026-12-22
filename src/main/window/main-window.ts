import { join } from "node:path";
import { app, BrowserWindow, dialog, nativeTheme, type MessageBoxOptions } from "electron";
import type { ThemeChoice, ZoomStep } from "../../shared/bridge-contract.ts";
import { curatedLook, curatedTheme, themeSource } from "../../shared/themes/curated-themes.ts";
import { overlayStyle, titleBarSetup, trafficLights } from "../platform/title-bar.ts";
import { saveButton } from "../agents/agent-question.ts";
import {
  asksToQuit,
  quitButton,
  quitQuestion,
  type Leaving,
  type QuitFacts,
} from "./quit-question.ts";
import { noticesRecorded, recordQuestion } from "../platform/system-notices.ts";
import { runsQuietly, startedByDriver } from "./verification.ts";
import { secureWebPreferences } from "./web-preferences.ts";
import { setWindowFrame } from "./window-frame.ts";
import { keptZoomLevel, zoomFactor, zoomLevelAfter } from "./zoom.ts";

let created: BrowserWindow | undefined;
let theme: ThemeChoice = "system";
let recolour: (() => void) | undefined;
let zoomTo: ((level: number) => void) | undefined;

function windowBackground(): string {
  const dark = nativeTheme.shouldUseDarkColors || curatedTheme(theme) !== undefined;
  return curatedLook(theme)?.tokens.bg ?? (dark ? "#08080A" : "#FFFFFF");
}

export function mainWindow(): BrowserWindow | undefined {
  return created === undefined || created.isDestroyed() ? undefined : created;
}

export function showTheme(choice: ThemeChoice): void {
  if (choice === theme) return;
  theme = choice;
  nativeTheme.themeSource = themeSource(choice);
  recolour?.();
}

export function zoomWindow(step: ZoomStep): void {
  const window = mainWindow();
  if (window !== undefined) zoomTo?.(zoomLevelAfter(window.webContents.getZoomLevel(), step));
}

export function bringToFront(): void {
  const window = mainWindow();
  if (window === undefined) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

export function windowInFront(): boolean {
  const window = mainWindow();
  return window !== undefined && window.isVisible() && !window.isMinimized() && window.isFocused();
}

export async function askToQuit(facts: QuitFacts, leaving: Leaving): Promise<boolean> {
  const window = mainWindow();
  if (!asksToQuit(facts) || window === undefined) return true;
  const question = quitQuestion(facts, leaving);
  if (startedByDriver()) {
    await recordQuestion(question.message);
    return true;
  }
  const { response } = await dialog.showMessageBox(window, question);
  return response === quitButton;
}

export async function askToConfirm(question: MessageBoxOptions): Promise<boolean> {
  const window = mainWindow();
  if (window === undefined) return false;
  if (startedByDriver() && noticesRecorded()) {
    await recordQuestion(`${question.message}\n${question.detail ?? ""}`);
    return true;
  }
  const { response } = await dialog.showMessageBox(window, question);
  return response === saveButton;
}

export async function createMainWindow(
  entryUrl: string,
  leaving: () => boolean,
): Promise<BrowserWindow> {
  const quiet = runsQuietly();
  const titleBar = titleBarSetup(theme, nativeTheme.shouldUseDarkColors);
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: "Satellite",
    show: false,
    backgroundColor: windowBackground(),
    ...titleBar.options,
    webPreferences: {
      ...secureWebPreferences(join(import.meta.dirname, "../preload/preload.cjs")),
      backgroundThrottling: !quiet,
    },
  });
  created = window;
  window.setMenuBarVisibility(false);
  let zoom = 1;
  const frame = (fullScreen: boolean) => {
    setWindowFrame({ frame: titleBar.frame, fullScreen, zoom });
  };
  frame(window.isFullScreen());
  window.on("enter-full-screen", () => {
    frame(true);
  });
  window.on("leave-full-screen", () => {
    frame(false);
  });
  const paint = () => {
    if (window.isDestroyed()) return;
    window.setBackgroundColor(windowBackground());
    if (titleBar.frame === "overlay") {
      window.setTitleBarOverlay(overlayStyle(theme, nativeTheme.shouldUseDarkColors, zoom));
    }
  };
  recolour = paint;
  const applyZoom = (asked: number) => {
    const level = keptZoomLevel(asked);
    window.webContents.setZoomLevel(level);
    zoom = zoomFactor(level);
    if (titleBar.frame === "inset") window.setWindowButtonPosition(trafficLights(zoom));
    paint();
    frame(window.isFullScreen());
  };
  zoomTo = applyZoom;
  window.webContents.on("did-navigate", () => {
    applyZoom(window.webContents.getZoomLevel());
  });
  nativeTheme.on("updated", paint);
  window.once("closed", () => {
    nativeTheme.off("updated", paint);
    if (recolour === paint) recolour = undefined;
    if (zoomTo === applyZoom) zoomTo = undefined;
  });
  window.on("close", (event) => {
    if (leaving()) return;
    event.preventDefault();
    app.quit();
  });
  if (!quiet) {
    window.once("ready-to-show", () => {
      window.show();
    });
  }
  let reloaded = false;
  window.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit" || window.isDestroyed()) return;
    if (!reloaded) {
      reloaded = true;
      void window.loadURL(entryUrl);
      return;
    }
    void dialog
      .showMessageBox(window, {
        type: "error",
        message: "Satellite's window stopped working again",
        detail: "Your sessions ended with it. Quit, then open Satellite again.",
        buttons: ["Quit Satellite"],
      })
      .then(() => {
        app.quit();
      });
  });
  await window.loadURL(entryUrl);
  return window;
}
