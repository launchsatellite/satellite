import { githubRepository } from "../shared/extensions/official.ts";

const textChars = 500;
const address =
  /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@(?:ssh\.)?github\.com(?::\d{1,5}\/|[:/]))([^/\s?#]+\/[^/\s?#]+)(?:[/?#]\S*)?$/i;
const oneTimeCode = /(?<![A-Z0-9-])[A-Z0-9]{4}-[A-Z0-9]{4}(?![A-Z0-9-])/g;

export function repositoryFrom(text: string): string | null {
  const said = text.trim();
  if (said.length > textChars) return null;
  const name = (address.exec(said)?.[1] ?? said).replace(/\.git$/i, "");
  return githubRepository.safeParse(name).data ?? null;
}

export function oneTimeCodeIn(text: string): string | null {
  return text.match(oneTimeCode)?.at(-1) ?? null;
}
