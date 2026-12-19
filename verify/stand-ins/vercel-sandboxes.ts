import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

const sandbox = z.looseObject({ name: z.string(), tags: z.record(z.string(), z.string()) });
const saved = z.object({
  project: z.boolean(),
  grok: z.boolean(),
  web: z.string().nullable(),
  sandboxes: z.record(z.string(), sandbox),
});
const made = z.object({
  name: z.string(),
  region: z.string(),
  timeout: z.number(),
  tags: z.record(z.string(), z.string()),
});
const changed = z.object({ tags: z.record(z.string(), z.string()) });
const command = z.object({ args: z.array(z.string()) });
const project = {
  id: "prj_verify",
  name: "satellite-cloud",
  ssoProtection: { deploymentType: "all" },
};
const runName = /^\/v2\/sandboxes\/sessions\/ses-(satellite-[a-z0-9-]+)(\/[a-z-]+)?$/;
const sandboxName = /^\/v2\/sandboxes\/(satellite-[a-z0-9-]+)(\/fork)?$/;
const stamps = { github: "a".repeat(64), ready: "b".repeat(64) };

export async function answerSandboxes(
  folder: string,
  method: string,
  path: string,
): Promise<unknown> {
  const file = join(folder, "stand-in-sandboxes.json");
  const state = saved.parse(
    existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : { project: false, grok: false, web: null, sandboxes: {} },
  );
  const body = (): unknown => JSON.parse(readFileSync(0, "utf8"));
  const keep = (answer: unknown) => {
    writeFileSync(file, JSON.stringify(state));
    return answer;
  };
  if (path === "/v11/projects" && method === "POST") {
    state.project = true;
    return keep(project);
  }
  if (!state.project) return undefined;
  if (path === "/v9/projects/satellite-cloud" || path === "/v9/projects/prj_verify") {
    const production =
      state.web === null ? null : { id: "dpl_verify", alias: ["satellite-verify.vercel.app"] };
    return { ...project, targets: { production } };
  }
  if (path === "/v4/aliases") return { aliases: [] };
  if (path === "/v6/deployments") {
    const meta = { satellite: state.web };
    return { deployments: state.web === null ? [] : [{ uid: "dpl_verify", meta }] };
  }
  if (path === "deploy") {
    await delay(700);
    state.web = method;
    return keep({});
  }
  if (path === "/v2/sandboxes") {
    return { sandboxes: Object.values(state.sandboxes), pagination: { next: null } };
  }
  const [, named, fork] = sandboxName.exec(path) ?? [];
  if (path === "/v3/sandboxes" || fork !== undefined) {
    const { name, region, timeout, tags } = made.parse(body());
    const times = { createdAt: 1, statusUpdatedAt: 1 };
    const networkPolicy = fork === undefined ? { mode: "allow-all" } : { mode: "deny-all" };
    const one = {
      ...{ name, region, timeout, tags, ...times, vcpus: 2, networkPolicy },
      ...{ status: "running", currentSessionId: `ses-${name}` },
    };
    state.sandboxes[name] = one;
    if (fork !== undefined) await delay(700);
    return keep({ sandbox: one });
  }
  const [, running, action] = runName.exec(path) ?? [];
  const one = state.sandboxes[named ?? running ?? ""];
  if (one === undefined) return undefined;
  if (named !== undefined) {
    if (method === "DELETE") {
      state.sandboxes = Object.fromEntries(
        Object.entries(state.sandboxes).filter(([name]) => name !== named),
      );
      return keep({});
    }
    if (method === "PATCH") one.tags = changed.parse(body()).tags;
    else one["status"] = "running";
    return keep({ sandbox: one });
  }
  const run = { id: one["currentSessionId"], status: "running", createdAt: 1, timeout: 900_000 };
  if (action === "/stop") {
    one["status"] = "stopped";
    await delay(1500);
    return keep({ session: run });
  }
  if (action === "/network-policy") {
    return { session: { ...run, networkPolicy: one["networkPolicy"] } };
  }
  if (action !== "/cmd") return undefined;
  const { args } = command.parse(body());
  if (one["status"] === "stopped") return undefined;
  if (args.includes("report")) {
    const step = existsSync(join(folder, "..", "copy-signed-in")) ? "ready" : "github";
    const since = args.at(-1)?.includes(stamps[step]) ?? false;
    await delay(since ? 1500 : 100);
    const report = {
      ...{ version: "0", stamp: stamps[step], at: 1, activeAt: 1, step, setup: "none" },
      ...{ github: null, problem: null, workspaces: [], sessions: [] },
    };
    const unpushed = step === "ready" ? { names: ["fix/login"], more: 0 } : null;
    return [
      { stream: "stdout", data: JSON.stringify({ ...report, unpushed }) },
      { command: { exitCode: 0 } },
    ];
  }
  const script = args.at(-1) ?? "";
  await delay(700);
  if (script.includes("--version")) {
    const grok = state.grok ? "grok 2.0.25 (stand-in)" : "";
    const data = `claude 2.1.353 (Claude Code)\ncodex codex-cli 0.179.0\ngrok ${grok}\n`;
    return [{ stream: "stdout", data }, { command: { exitCode: 0 } }];
  }
  if (script.includes("grok")) state.grok = true;
  return keep([{ command: { exitCode: 0 } }]);
}
