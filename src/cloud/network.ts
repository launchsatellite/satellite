import { z } from "zod";
import { addedHosts, listedHosts, type CloudNetwork } from "../shared/cloud-choices.ts";

export const newNetwork: CloudNetwork = { kind: "listed", hosts: [] };
export const widerDeck =
  "The Deck has a cloud copy with a wider network than Satellite asked for, so it was left as it is. Check its network or remove it.";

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
