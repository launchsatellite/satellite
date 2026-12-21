import { z } from "zod";

export type CloudNetwork = z.output<typeof cloudNetwork>;
export type CopyVariable = z.output<typeof copyVariable>;

const addedHostsLimit = 50;
const hostPattern =
  /^(?=.{4,253}$)(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

export const cloudHost = z.string().regex(hostPattern);
export const addedHosts = z.array(cloudHost).max(addedHostsLimit);
export const cloudNetwork = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("anywhere") }).readonly(),
  z.strictObject({ kind: z.literal("listed"), hosts: addedHosts.readonly() }).readonly(),
]);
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

const refusedVariables: ReadonlySet<string> = new Set([
  "PATH",
  "HOME",
  "SHELL",
  "TMUX",
  "TMUX_PANE",
  "TERM",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "NODE_OPTIONS",
  "ENV",
  "POSIXLY_CORRECT",
  "BASH",
  "BASHOPTS",
  "BASHPID",
  "SHELLOPTS",
  "SHLVL",
  "IFS",
  "_",
  "UID",
  "EUID",
  "PPID",
  "GROUPS",
  "FUNCNAME",
  "DIRSTACK",
  "PIPESTATUS",
  "LINENO",
  "SECONDS",
  "RANDOM",
  "SRANDOM",
  "EPOCHSECONDS",
  "EPOCHREALTIME",
  "HISTCMD",
  "OPTIND",
  "OPTARG",
  "OPTERR",
]);
const refusedPrefixes = ["BASH_", "COMP_", "READLINE_"];

export const setupChars = 2000;
export const setupCommand = z
  .string()
  .max(setupChars)
  .regex(/^[^\0]*$/);
export const variableName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,99}$/);
export const variableChars = 2000;
export const variablesLimit = 30;
const variablesBytes = 100_000;
const copyVariable = z.strictObject({
  name: variableName.refine((name) => !isRefusedVariable(name)),
  value: z
    .string()
    .max(variableChars)
    .regex(/^[^\0\r\n]*$/),
});
export const copyVariables = z
  .array(copyVariable)
  .max(variablesLimit)
  .refine((all) => new Set(all.map(({ name }) => name)).size === all.length)
  .refine(fitsVariables);

export function fitsVariables(all: readonly CopyVariable[]): boolean {
  return new TextEncoder().encode(JSON.stringify(all)).length <= variablesBytes;
}

export function isRefusedVariable(name: string): boolean {
  return refusedVariables.has(name) || refusedPrefixes.some((prefix) => name.startsWith(prefix));
}

export function isListedHost(host: string): boolean {
  return listedHosts.some(
    (listed) => listed === host || (listed.startsWith("*.") && host.endsWith(listed.slice(1))),
  );
}

export const filesGoneAt = 0;

export function hasFilesGone({ deletedAt }: { readonly deletedAt: number | null }): boolean {
  return deletedAt === filesGoneAt;
}

export const variablesStamp = z.string().regex(/^[0-9a-f]{64}$/);

export async function stampOf(variables: readonly CopyVariable[]): Promise<string> {
  const said = JSON.stringify(variables.map(({ name, value }) => [name, value]));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(said));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function isSameNetwork(one: CloudNetwork, other: CloudNetwork): boolean {
  if (one.kind === "anywhere" || other.kind === "anywhere") return one.kind === other.kind;
  const hosts = new Set(one.hosts);
  return hosts.size === new Set(other.hosts).size && other.hosts.every((host) => hosts.has(host));
}

export function isSeenNetwork({
  network,
  seenNetwork,
}: {
  readonly network?: CloudNetwork | undefined;
  readonly seenNetwork?: CloudNetwork | undefined;
}): boolean {
  return network === undefined || seenNetwork !== undefined;
}
