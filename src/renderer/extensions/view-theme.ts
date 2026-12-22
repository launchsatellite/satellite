import type { ViewTheme } from "../../shared/extensions/view-messages.ts";
import {
  appTokens,
  pairedGrounds,
  pixelTokens,
  textTokens,
} from "../../shared/themes/theme-look.ts";
import { shownLook } from "../ui/shown-theme.ts";

const viewTokens = [
  ...appTokens,
  "on-accent",
  "on-signal",
  "shadow",
  "selection",
  ...pairedGrounds.flatMap((ground) =>
    [...textTokens, ...pixelTokens].map((token) => `${ground}-${token}`),
  ),
];

export type ViewGround = "win" | "bg";

export function viewTheme(ground: ViewGround): ViewTheme {
  const styles = getComputedStyle(document.documentElement);
  const tokens: Record<string, string> = {};
  for (const name of viewTokens) {
    const value = styles.getPropertyValue(`--${name}`).trim();
    if (value !== "") tokens[name] = value;
  }
  const under = tokens[ground];
  if (under !== undefined) tokens["ground"] = under;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  return { type: shownLook()?.type ?? (dark ? "dark" : "light"), tokens };
}
