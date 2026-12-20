import { githubRepository } from "../shared/extensions/official.ts";

const textChars = 500;
const address =
  /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@(?:ssh\.)?github\.com(?::\d{1,5}\/|[:/]))([^/\s?#]+\/[^/\s?#]+)(?:[/?#]\S*)?$/i;
const codeLine = /one-time code/i;
const oneTimeCode = /(?<![A-Z0-9-])[A-Z0-9]{4}-[A-Z0-9]{4}(?![A-Z0-9-])/;

export function repositoryFrom(text: string): string | null {
  const said = text.trim();
  if (said.length > textChars) return null;
  const name = (address.exec(said)?.[1] ?? said).replace(/\.git$/i, "");
  return githubRepository.safeParse(name).data ?? null;
}

export function oneTimeCodeIn(printed: string): string | null {
  const said = printed.split("\n").find((line) => codeLine.test(line));
  return said?.split(codeLine).at(1)?.match(oneTimeCode)?.[0] ?? null;
}
