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
  "BASH_ENV",
  "ENV",
  "UID",
  "EUID",
  "PPID",
  "BASHOPTS",
  "BASH_VERSINFO",
  "POSIXLY_CORRECT",
  "SHELLOPTS",
]);

export const setupChars = 2000;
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
  return refusedVariables.has(name);
}

export function isListedHost(host: string): boolean {
  return listedHosts.some(
    (listed) => listed === host || (listed.startsWith("*.") && host.endsWith(listed.slice(1))),
  );
}
