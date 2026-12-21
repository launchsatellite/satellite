import { githubRepository } from "../shared/extensions/official.ts";

const textChars = 500;
const address =
  /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@(?:ssh\.)?github\.com(?::\d{1,5}\/|[:/]))([^/\s?#]+\/[^/\s?#]+)(?:[/?#]\S*)?$/i;
const codePhrase = "! First copy your one-time code:";
const codeLine = /^! First copy your one-time code: ([A-Z0-9]{4}-[A-Z0-9]{4})$/;

export function repositoryFrom(text: string): string | null {
  const said = text.trim();
  if (said.length > textChars) return null;
  const name = (address.exec(said)?.[1] ?? said).replace(/\.git$/i, "");
  return githubRepository.safeParse(name).data ?? null;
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
