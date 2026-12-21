import { createCloudClient, type CloudClient, type CloudSend } from "../../cloud/cloud-client.ts";
import { baseId, copyName } from "../../cloud/cloud-copy.ts";
import type {
  AgentId,
  CloudBase,
  CloudJob,
  CloudRegion,
  CloudTeam,
  CloudView,
  CloudWeb,
} from "../../shared/bridge-contract.ts";
import { BridgeFailure } from "../../shared/bridge-failure.ts";
import { installAgent, makeBase, readBase, restBase, useBase } from "./cloud-base.ts";
import { cloudProblem, problemChars } from "./cloud-problem.ts";
import { ensureProject, findProject } from "./cloud-project.ts";
import { deployWeb, readWeb, type WebParts } from "./cloud-web.ts";
import type { VercelRuns } from "./vercel-command.ts";

type Team = Pick<CloudTeam, "id" | "plan">;

export interface BaseTerminal {
  readonly args: string[];
  readonly close: () => void;
}

const restMs = 40_000;
const stillOn = "The base sandbox may still be on. It stops by itself within 15 minutes.";

function unread(error: unknown): { state: "unread"; problem: string } {
  return { state: "unread", problem: cloudProblem(error) };
}

const baseShell = "bash -l; exit 0";

export function createCloudSetup(vercel: VercelRuns, parts: WebParts, changed: () => void) {
  let team: Team | null = null;
  let unsure = false;
  let base: CloudBase = { state: "closed" };
  let web: CloudWeb = { state: "closed" };
  let working: CloudJob | null = null;
  let problem: CloudView["problem"] = null;
  let following = new AbortController();
  let reading = 0;
  let job: Promise<void> = Promise.resolve();
  let lastRead: Promise<void> = Promise.resolve();

  const sender = (id: string, signal: AbortSignal): CloudSend => {
    const send = vercel.sender(id);
    return (request) => send({ ...request, signal });
  };

  const clientOf = async (id: string, signal: AbortSignal): Promise<CloudClient | undefined> => {
    const send = sender(id, signal);
    const project = await findProject(send);
    return project === undefined ? undefined : createCloudClient(send, project.id);
  };

  const look = async ({ id, plan }: Team, signal: AbortSignal): Promise<[CloudBase, CloudWeb]> => {
    const send = sender(id, signal);
    const project = await findProject(send);
    if (project === undefined) return [{ state: "none" }, { state: "none" }];
    return Promise.all([
      readBase(createCloudClient(send, project.id), signal).catch(unread),
      readWeb(send, project, plan, parts).catch(unread),
    ]);
  };

  const read = async (of: Team, signal: AbortSignal): Promise<void> => {
    reading += 1;
    const turn = reading;
    const found = await look(of, signal).catch((error: unknown) => {
      const failed = signal.aborted ? ({ state: "reading" } as const) : unread(error);
      return [failed, failed] as const;
    });
    if (signal.aborted || turn !== reading) return;
    [base, web] = found;
    changed();
  };

  const rest = async (id: string): Promise<void> => {
    const signal = AbortSignal.timeout(restMs);
    const client = await clientOf(id, signal);
    if (client !== undefined) await restBase(client, signal);
  };

  const start = (
    what: CloudJob,
    task: (of: Team, signal: AbortSignal, starting: () => void) => Promise<() => void>,
  ) => {
    const of = team;
    if (of === null) throw new BridgeFailure("refused", "Connect Vercel and pick a team first.");
    if (unsure) {
      throw new BridgeFailure("failed", "Satellite couldn't check who is on that team. Try again.");
    }
    if (working !== null) {
      throw new BridgeFailure("limit", "Satellite is still setting something up. Try again soon.");
    }
    const { signal } = following;
    reading += 1;
    working = what;
    problem = null;
    changed();
    job = (async () => {
      const run = { started: false };
      const failures: string[] = [];
      try {
        const settle = await task(of, signal, () => {
          run.started = true;
        });
        if (!signal.aborted) settle();
      } catch (error) {
        if (!signal.aborted) failures.push(cloudProblem(error));
      }
      if (run.started) {
        await rest(of.id).catch((error: unknown) => {
          console.error("Satellite could not stop the base sandbox", error);
          failures.unshift(stillOn);
        });
      }
      working = null;
      if (!signal.aborted && failures.length > 0) {
        if (what === "web") web = { state: "reading" };
        problem = { job: what, text: failures.join(" ").slice(0, problemChars) };
      }
      changed();
      const stale = signal.aborted || failures.length > 0 || base.state === "reading";
      if (team !== null && (stale || web.state === "reading")) void read(team, following.signal);
    })();
  };

  const settleBase = (next: CloudBase) => () => {
    base = next;
  };

  return {
    view: (): Omit<CloudView, "account" | "copies"> => ({ base, web, working, problem }),
    follow(next: Team | null | undefined): void {
      unsure = next === undefined;
      if (next === undefined) return;
      const moved = next?.id !== team?.id;
      team = next;
      if (moved) {
        following.abort();
        following = new AbortController();
        problem = null;
        base = web = { state: next === null ? "closed" : "reading" };
      }
      if (next !== null && working === null) lastRead = read(next, following.signal);
    },
    setUp(region: CloudRegion): void {
      start("base", async ({ id }, signal, starting) => {
        const send = sender(id, signal);
        const client = createCloudClient(send, await ensureProject(send));
        return settleBase(await makeBase(client, region, signal, starting));
      });
    },
    install(agent: AgentId): void {
      start(agent, async ({ id }, signal, starting) => {
        const client = await clientOf(id, signal);
        return settleBase(await installAgent(client, agent, signal, starting));
      });
    },
    async open(): Promise<BaseTerminal> {
      const opened = Promise.withResolvers<BaseTerminal>();
      start("terminal", async ({ id }, signal, starting) => {
        const closed = Promise.withResolvers<undefined>();
        const close = () => {
          closed.resolve(undefined);
        };
        signal.addEventListener("abort", close, { once: true });
        try {
          const send = sender(id, signal);
          const project = await findProject(send);
          const client = project && createCloudClient(send, project.id);
          const next = await useBase(client, signal, starting, async () => {
            const args = vercel.withAccount([
              ...["sandbox", "exec", "--interactive", "--no-extend-timeout"],
              ...[
                "--project",
                project?.id ?? "",
                "--scope",
                id,
                copyName({ kind: "base", id: baseId }),
              ],
              ...["--", "bash", "-c", baseShell],
            ]);
            opened.resolve({ args, close });
            await closed.promise;
            signal.throwIfAborted();
          });
          return settleBase(next);
        } finally {
          signal.removeEventListener("abort", close);
          opened.reject(new BridgeFailure("failed", "The base sandbox didn't open. Try again."));
        }
      });
      return opened.promise;
    },
    deploy(): void {
      start("web", async (of, signal) => {
        const next = await deployWeb(vercel, (limit) => sender(of.id, limit), of, parts, signal);
        return () => {
          web = next;
        };
      });
    },
    settled: (): Promise<void> => job,
    known: (): Promise<void> => lastRead,
    async stop(): Promise<void> {
      following.abort();
      await job;
    },
  };
}
