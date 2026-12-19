import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

const sandbox = z.looseObject({ name: z.string(), tags: z.record(z.string(), z.string()) });
const saved = z.object({
  project: z.boolean(),
  grok: z.boolean(),
  web: z.string().nullable(),
  sandbox: sandbox.nullable(),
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
const session = "ses_verify";

export async function answerSandboxes(
  folder: string,
  method: string,
  path: string,
): Promise<unknown> {
  const file = join(folder, "stand-in-sandboxes.json");
  const state = saved.parse(
    existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : { project: false, grok: false, web: null, sandbox: null },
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
    const sandboxes = state.sandbox === null ? [] : [state.sandbox];
    return { sandboxes, pagination: { next: null } };
  }
  if (path === "/v3/sandboxes") {
    const { name, region, timeout, tags } = made.parse(body());
    const times = { createdAt: 1, statusUpdatedAt: 1 };
    state.sandbox = {
      ...{ name, region, timeout, tags, ...times, vcpus: 2 },
      ...{ status: "running", currentSessionId: session, networkPolicy: { mode: "allow-all" } },
    };
    return keep({ sandbox: state.sandbox });
  }
  if (state.sandbox === null) return undefined;
  if (path === "/v2/sandboxes/satellite-base") {
    if (method === "PATCH") state.sandbox.tags = changed.parse(body()).tags;
    else state.sandbox["status"] = "running";
    return keep({ sandbox: state.sandbox });
  }
  const run = { id: session, status: "running", createdAt: 1, timeout: 900_000 };
  if (path === `/v2/sandboxes/sessions/${session}/stop`) {
    state.sandbox["status"] = "stopped";
    return keep({ session: run });
  }
  if (path === `/v2/sandboxes/sessions/${session}/network-policy`) {
    return { session: { ...run, networkPolicy: { mode: "allow-all" } } };
  }
  if (path !== `/v2/sandboxes/sessions/${session}/cmd`) return undefined;
  const script = command.parse(body()).args.at(-1) ?? "";
  await delay(700);
  if (script.includes("--version")) {
    const grok = state.grok ? "grok 2.0.25 (stand-in)" : "";
    const data = `claude 2.1.353 (Claude Code)\ncodex codex-cli 0.179.0\ngrok ${grok}\n`;
    return [{ stream: "stdout", data }, { command: { exitCode: 0 } }];
  }
  if (script.includes("grok")) state.grok = true;
  return keep([{ command: { exitCode: 0 } }]);
}
