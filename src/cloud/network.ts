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
  "nodejs.org",
  "pypi.org",
  "files.pythonhosted.org",
];

const policyAnswer = z.union([
  z.object({ mode: z.literal("allow-all") }),
  z.object({ mode: z.literal("deny-all") }),
  z.object({ mode: z.literal("custom"), allowedDomains: z.array(z.string()).optional() }),
]);

export function networkPolicy(network: CloudNetwork): object {
  if (network.kind === "anywhere") return { mode: "allow-all" };
  return { allow: [...new Set([...listedHosts, ...network.hosts])] };
}

export function networkOf(answer: unknown): CloudNetwork {
  if (answer === undefined) return { kind: "anywhere" };
  const policy = policyAnswer.safeParse(answer);
  if (!policy.success || policy.data.mode === "deny-all") return { kind: "listed", hosts: [] };
  if (policy.data.mode === "allow-all") return { kind: "anywhere" };
  const added = (policy.data.allowedDomains ?? []).filter(
    (host) => !listedHosts.includes(host) && cloudHost.safeParse(host).success,
  );
  return { kind: "listed", hosts: added.slice(0, addedHostsLimit) };
}
