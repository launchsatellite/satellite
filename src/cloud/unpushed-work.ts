import { visibleText } from "../shared/visible-text.ts";
import { unpushedSoFar, unpushedTag, type CloudCopy } from "./cloud-copy.ts";
import type { CopyReport } from "./kit-calls.ts";

export interface ReadCopy {
  copy: CloudCopy;
  report: CopyReport | null;
  problem: string | null;
}

const namedChars = 190;

function leftIn({ step, unpushed }: CopyReport): string {
  const isUncloned = step === "github" || step === "clone" || step === "failed";
  return isUncloned ? "" : visibleText(unpushedTag(unpushed)).slice(0, namedChars);
}

export function unpushedIn({ copy, report, problem }: ReadCopy): string {
  if (copy.kind === "deck") return "";
  if (report === null) {
    return copy.state === "on" ? unpushedSoFar(copy.unpushed) : copy.unpushed;
  }
  return problem === null ? leftIn(report) : unpushedSoFar(leftIn(report));
}
