import { visibleText } from "../shared/visible-text.ts";
import { unknownWork, unpushedTag, type CloudCopy } from "./cloud-copy.ts";
import type { CopyReport } from "./kit-calls.ts";

export const unpushedChars = 200;

export function unpushedSoFar(noted: string): string {
  if (noted === unknownWork || noted.startsWith(`${unknownWork} `)) return noted;
  return `${unknownWork} ${noted}`.trim();
}

export function unpushedIn(
  copy: Pick<CloudCopy, "unpushed">,
  report: Pick<CopyReport, "step" | "unpushed"> | null,
): string {
  if (report === null) return copy.unpushed.slice(0, unpushedChars);
  if (report.step === "github" || report.step === "clone" || report.step === "failed") return "";
  return visibleText(unpushedTag(report.unpushed)).slice(0, unpushedChars);
}
