import { readFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { z } from "zod";
import { resolveInside } from "../src/main/platform/paths.ts";
import { hookEvents } from "../src/main/sessions/claude-launch.ts";
import { projectHues } from "../src/shared/project-glyph.ts";
import { standInAccountSchema } from "./stand-ins/stand-in-account.ts";

export type Scenario = z.infer<typeof scenarioSchema>;
export type RepoStep = z.infer<typeof repoStepSchema>;

const kebabCase = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const scenariosRoot = join(import.meta.dirname, "scenarios");
const repoStepSchema = z.union([
  z.strictObject({
    write: z.union([
      z.strictObject({
        path: z.string().min(1),
        content: z.string(),
        executable: z.boolean().optional(),
      }),
      z.strictObject({
        path: z.string().min(1),
        base64: z.base64(),
        executable: z.boolean().optional(),
      }),
    ]),
  }),
  z.strictObject({ git: z.array(z.string()).min(1) }),
]);
const ghResult = {
  stdout: z.string().optional(),
  stderr: z.string().optional(),
  exitCode: z.int().min(0).max(255).optional(),
};
const ghAnswerSchema = z.union([
  z.strictObject({ args: z.array(z.string()), ...ghResult }),
  z.strictObject({
    call: z.enum(["pull-request", "threads", "run-events", "failed-log"]),
    number: z.int().min(1).optional(),
    branch: z.string().min(1).optional(),
    json: z.unknown().optional(),
    after: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,40}$/)
      .optional(),
    ...ghResult,
  }),
]);
const seededFileSchema = z.strictObject({ path: z.string().min(1), content: z.string() });
const claudeStepSchema = z.union([
  z.strictObject({ print: z.string() }),
  z.strictObject({ wait: z.int().min(0).max(60_000) }),
  z.strictObject({ flood: z.int().min(1).max(50_000_000) }),
  z.strictObject({ spin: z.int().min(1).max(60_000) }),
  z.strictObject({ child: z.enum(["ignores-hangup", "dev-server"]) }),
  z.strictObject({ stubborn: z.literal(true) }),
  z.strictObject({
    hook: z.enum(hookEvents),
    fields: z.record(z.string(), z.string()).optional(),
    file: z.string().min(1).max(512).optional(),
  }),
  z.strictObject({ await: z.string().min(1) }),
  z.strictObject({ until: z.string().regex(/^[a-z][a-z0-9-]{0,40}$/) }),
  z.strictObject({ trust: z.literal(true) }),
  z.strictObject({ exit: z.int().min(0).max(255) }),
]);

export const strippedVariables: ReadonlySet<string> = new Set([
  "ELECTRON_RUN_AS_NODE",
  "NODE_OPTIONS",
  "SATELLITE_CLAUDE",
  "SATELLITE_CODEX",
  "SATELLITE_GROK",
  "SATELLITE_VERCEL",
  "SATELLITE_GIT",
  "CLAUDECODE",
]);
export const strippedPrefixes = ["CLAUDE_CODE_"];
export const homeVariables: ReadonlySet<string> = new Set([
  "HOME",
  "USERPROFILE",
  "CLAUDE_CONFIG_DIR",
  "ANTHROPIC_CONFIG_DIR",
  "CODEX_HOME",
]);
const runtimeVariables = new Set([
  "PATH",
  "ELECTRON_EXEC_PATH",
  "NODE_PATH",
  "TMPDIR",
  "TEMP",
  "TMP",
]);
const isolatingPrefixes = [...strippedPrefixes, "GIT_", "SATELLITE_", "ELECTRON_", "NODE_"];

const environmentName = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]*$/)
  .refine(
    (name) =>
      !strippedVariables.has(name) &&
      !homeVariables.has(name) &&
      !runtimeVariables.has(name) &&
      !isolatingPrefixes.some((prefix) => name.startsWith(prefix)),
    "names a variable the driver sets, removes or runs on",
  );

const profilePartSchema = z.strictObject({ account: standInAccountSchema.nullable() }).nullable();
const profileSchema = z.strictObject({
  name: z.string().min(1).max(40),
  hue: z.enum(projectHues),
  onProject: z.boolean(),
  claude: profilePartSchema,
  codex: profilePartSchema,
});

const vercelTeamSchema = z.strictObject({
  name: z.string(),
  slug: z.string().regex(kebabCase),
  plan: z.enum(["hobby", "pro", "enterprise"]),
  others: z.array(z.string()),
});
const vercelSchema = z.union([
  z.strictObject({
    version: z.string(),
    signedIn: z.boolean(),
    username: z.string().regex(kebabCase),
    teams: z.array(vercelTeamSchema).min(1),
  }),
  z.strictObject({ missing: z.literal(true) }),
]);

export const scenarioSchema = z.strictObject({
  description: z.string(),
  repo: z.array(repoStepSchema),
  home: z.array(seededFileSchema).optional(),
  userHome: z.array(seededFileSchema).optional(),
  folders: z
    .array(z.strictObject({ name: z.string().regex(kebabCase), steps: z.array(repoStepSchema) }))
    .optional(),
  workspaces: z
    .array(z.strictObject({ name: z.string().regex(kebabCase), steps: z.array(repoStepSchema) }))
    .optional(),
  held: z
    .array(z.strictObject({ workspace: z.string().regex(kebabCase), knownId: z.boolean() }))
    .optional(),
  profiles: z.array(profileSchema).max(10).optional(),
  extensions: z.array(z.string().regex(kebabCase)).max(4).optional(),
  environment: z.record(environmentName, z.string()).optional(),
  gitStandIn: z.literal(true).optional(),
  updates: z
    .strictObject({
      answer: z.enum(["none", "ready", "offline", "checksum", "read-only"]),
      version: z.string().max(32),
    })
    .optional(),
  gh: z.array(ghAnswerSchema),
  codex: z.strictObject({ version: z.string() }).optional(),
  grok: z.strictObject({ version: z.string() }).optional(),
  vercel: vercelSchema.optional(),
  claude: z.union([
    z.strictObject({
      version: z.string(),
      resumeFails: z.literal(true).optional(),
      script: z.array(claudeStepSchema),
    }),
    z.strictObject({ missing: z.literal(true) }),
  ]),
});

export async function loadScenario(
  name: string,
): Promise<{ dir: string; file: string; scenario: Scenario }> {
  const dir = kebabCase.test(name) ? await resolveInside(scenariosRoot, name) : undefined;
  if (dir === undefined) throw new Error(`no scenario named ${name} in verify/scenarios`);
  const file = join(dir, "scenario.json");
  let json: unknown;
  try {
    json = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new Error(`scenario ${name} is not valid JSON. ${String(error)}`, { cause: error });
  }
  const parsed = scenarioSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`scenario ${name} is invalid\n${z.prettifyError(parsed.error)}`);
  }
  const seedsProjects = parsed.data.home?.some(
    (seeded) => normalize(seeded.path) === "projects.json",
  );
  if (parsed.data.workspaces !== undefined && seedsProjects === true) {
    throw new Error(`scenario ${name} seeds projects.json twice`);
  }
  if (parsed.data.profiles !== undefined && parsed.data.workspaces === undefined) {
    throw new Error(`scenario ${name} seeds profiles without the project workspaces makes`);
  }
  return { dir, file, scenario: parsed.data };
}
