import { app, Menu, type MenuItemConstructorOptions } from "electron";
import type { ZoomStep } from "../../shared/bridge-contract.ts";
import { bringToFront, zoomWindow } from "./main-window.ts";
import { askForSettings } from "./window-frame.ts";

function zoomItem(label: string, step: ZoomStep, accelerator?: string): MenuItemConstructorOptions {
  return {
    label,
    accelerator,
    click: () => {
      zoomWindow(step);
    },
  };
}

function menuTemplate(): MenuItemConstructorOptions[] {
  const appMenu: MenuItemConstructorOptions[] =
    process.platform === "darwin"
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              {
                label: "Settings…",
                accelerator: "CommandOrControl+,",
                registerAccelerator: false,
                click: () => {
                  bringToFront();
                  askForSettings();
                },
              },
              { type: "separator" },
              { role: "hide" },
              { role: "quit" },
            ],
          },
        ]
      : [];
  const viewItems: MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [
          zoomItem("Actual Size", "actual"),
          zoomItem("Zoom In", "in", "Command+Plus"),
          zoomItem("Zoom Out", "out", "Command+-"),
        ]
      : []),
    ...(app.isPackaged ? [] : [{ role: "reload" } as const, { role: "toggleDevTools" } as const]),
  ];
  const viewMenu: MenuItemConstructorOptions[] =
    viewItems.length === 0 ? [] : [{ label: "View", submenu: viewItems }];
  return [
    ...appMenu,
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    ...viewMenu,
    { label: "Window", submenu: [{ role: "minimize" }, { role: "close" }] },
  ];
}

export function installAppMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate()));
}
