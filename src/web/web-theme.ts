import { forceScheme, onThemeChange, showTheme } from "../renderer/ui/shown-theme.ts";
import type { ThemeChoice } from "../shared/bridge-contract.ts";
import { themeSource } from "../shared/themes/curated-themes.ts";

const darkMedia = "(prefers-color-scheme: dark)";
const media = { system: darkMedia, dark: "all", light: "not all" } as const;
const darkRules: CSSMediaRule[] = [];
let isPainting = false;

function paintBar(): void {
  const color = getComputedStyle(document.body).backgroundColor;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.removeAttribute("media");
    meta.setAttribute("content", color);
  }
}

function findDarkRules(): void {
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (
        rule instanceof CSSMediaRule &&
        rule.conditionText.includes("prefers-color-scheme: dark")
      ) {
        darkRules.push(rule);
      }
    }
  }
}

export function showWebTheme(choice: ThemeChoice): void {
  if (darkRules.length === 0) findDarkRules();
  const scheme = themeSource(choice);
  for (const rule of darkRules) rule.media.mediaText = media[scheme];
  forceScheme(scheme === "system" ? undefined : scheme);
  showTheme(choice);
  if (!isPainting) onThemeChange(paintBar);
  isPainting = true;
  paintBar();
}
