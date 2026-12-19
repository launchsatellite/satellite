import { z } from "zod";

export type CloudNetwork =
  { readonly kind: "anywhere" } | { readonly kind: "listed"; readonly hosts: readonly string[] };

const addedHostsLimit = 50;
const hostPattern =
  /^(?=.{4,253}$)(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

export const cloudHost = z.string().regex(hostPattern);
export const addedHosts = z.array(cloudHost).max(addedHostsLimit);

export const listedHosts: readonly string[] = [
  "github.com",
  "*.github.com",
  "*.githubusercontent.com",
  "anthropic.com",
  "*.anthropic.com",
  "claude.ai",
  "*.claude.ai",
  "claude.com",
  "*.claude.com",
  "openai.com",
  "*.openai.com",
  "chatgpt.com",
  "*.chatgpt.com",
  "x.ai",
  "*.x.ai",
  "grok.com",
  "*.grok.com",
  "registry.npmjs.org",
  "registry.yarnpkg.com",
  "pypi.org",
  "files.pythonhosted.org",
];

const closedAnswer = z.strictObject({ mode: z.literal("deny-all") });
const listedAnswer = z.strictObject({
  mode: z.literal("custom"),
  allowedDomains: z.array(z.string()),
});

function allowed(network: CloudNetwork & { readonly kind: "listed" }): string[] {
  return [...new Set([...listedHosts, ...network.hosts])];
}

export function networkPolicy(network: CloudNetwork): object {
  return network.kind === "anywhere" ? { mode: "allow-all" } : { allow: allowed(network) };
}

export function networkOf(answer: unknown): CloudNetwork {
  if (closedAnswer.safeParse(answer).success) return { kind: "listed", hosts: [] };
  const policy = listedAnswer.safeParse(answer);
  if (!policy.success) return { kind: "anywhere" };
  const added = addedHosts.safeParse(
    policy.data.allowedDomains.filter((host) => !listedHosts.includes(host)),
  );
  return added.success ? { kind: "listed", hosts: added.data } : { kind: "anywhere" };
}

export function isWithin(given: CloudNetwork, asked: CloudNetwork): boolean {
  if (asked.kind === "anywhere") return true;
  return given.kind === "listed" && given.hosts.every((host) => asked.hosts.includes(host));
}
