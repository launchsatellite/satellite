import { addedRepository } from "../cloud/web-calls.ts";

const textChars = 500;
const address =
  /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@(?:ssh\.)?github\.com[:/])([^/\s?#]+\/[^/\s?#]+)((?:[/?#]\S*)?)$/i;
const reserved = new Set([
  ...["orgs", "settings", "users", "apps", "marketplace", "sponsors", "topics", "features"],
  ...["login", "new", "notifications", "explore", "pulls", "issues", "search"],
]);
const codePhrase = "! First copy your one-time code:";
const codeLine = /^! First copy your one-time code: ([A-Z0-9]{4}-[A-Z0-9]{4})$/;

export function repositoryFrom(text: string): string | null {
  const said = text.trim();
  if (said.length > textChars) return null;
  const [, found, tail = ""] = address.exec(said) ?? [];
  if (tail.includes("..") || /github\.com:\d+\//i.test(said)) return null;
  const name = (found ?? said).replace(/\.git$/i, "");
  const owner = name.split("/")[0] ?? "";
  if (reserved.has(owner.toLowerCase())) return null;
  return addedRepository.safeParse(name).data ?? null;
}

export function oneTimeCodeIn(printed: string): string | null {
  const rows = printed.split("\n").map((row) => row.trim());
  const lines = rows.map((row, at) =>
    row.endsWith(codePhrase) && at + 1 < rows.length ? `${row} ${rows[at + 1] ?? ""}` : row,
  );
  const codes = new Set(lines.flatMap((line) => codeLine.exec(line)?.[1] ?? []));
  const [code, ...others] = codes;
  return others.length === 0 ? (code ?? null) : null;
}
