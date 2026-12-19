import { CloudRefusal, type CloudClient, CloudTrouble } from "./cloud-client.ts";
import {
  minuteMs,
  quietMs,
  unknownWork,
  unpushedSoFar,
  unpushedTag,
  type CloudCopy,
} from "./cloud-copy.ts";
import { copyReport, reportWaitMs, type CopyReport } from "./kit-calls.ts";
import { callKit } from "./kit-upload.ts";

export type Renewal = { readonly kind: "stop" } | { readonly kind: "extend"; readonly ms: number };

export const leaseMs = 20 * minuteMs;
const reportChars = 2 * 1024 * 1024;
const reportMs = 30_000;

export function renewalOf(
  quiet: CloudCopy["quiet"],
  run: { readonly startedAt: number; readonly endsAt: number },
  report: Pick<CopyReport, "at" | "activeAt" | "sessions" | "setup" | "step">,
  now: number,
): Renewal {
  const works =
    report.step === "clone" ||
    report.setup === "running" ||
    report.sessions.some((one) => one.state === "running" && one.status === "working");
  const idleMs = Math.max(0, report.at - report.activeAt);
  const lastWork = Math.max(run.startedAt, now - idleMs);
  if (!works && now - lastWork >= quietMs[quiet]) return { kind: "stop" };
  return { kind: "extend", ms: Math.max(0, leaseMs - (run.endsAt - now)) };
}

function reportOf(text: string): CopyReport | undefined {
  try {
    return copyReport.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

export async function readReport(
  client: CloudClient,
  session: string,
  since: string | null = null,
): Promise<CopyReport> {
  const waitMs = since === null ? 0 : reportWaitMs;
  const { exitCode, stdout } = await callKit(
    client,
    session,
    "report",
    { since, waitMs },
    waitMs + reportMs,
  );
  const read = exitCode === 0 && stdout.length <= reportChars ? reportOf(stdout) : undefined;
  if (read === undefined) throw new CloudTrouble("That copy's report couldn't be read.");
  return read;
}

function isAsleep(error: unknown): boolean {
  return error instanceof CloudRefusal && error.status === 410;
}

async function note(client: CloudClient, copy: CloudCopy, unpushed: string): Promise<void> {
  if (unpushed === copy.unpushed) return;
  const latest = (await client.list()).find(({ session }) => session === copy.session);
  if (latest !== undefined) await client.noteUnpushed(latest, unpushed);
}

async function reportOrNote(client: CloudClient, copy: CloudCopy): Promise<CopyReport> {
  try {
    return await readReport(client, copy.session);
  } catch (error) {
    if (!isAsleep(error)) await note(client, copy, unknownWork);
    throw error;
  }
}

async function renewOn(
  client: CloudClient,
  copy: CloudCopy,
  now: () => number,
): Promise<"stopped" | "kept"> {
  const [run, report] = await Promise.all([client.run(copy.session), reportOrNote(client, copy)]);
  const renewal = renewalOf(copy.quiet, run, report, now());
  if (renewal.kind === "extend" && renewal.ms >= minuteMs) {
    try {
      await client.extend(copy.session, renewal.ms);
    } catch (error) {
      if (!(error instanceof CloudRefusal && error.status === 400)) throw error;
      console.log("Vercel gave a copy no more time", error.message);
    }
  }
  const left = unpushedTag(report.unpushed);
  if (report.step === "ready") {
    await note(client, copy, renewal.kind === "stop" ? left : unpushedSoFar(left));
  }
  if (renewal.kind === "extend") return "kept";
  await client.stop(copy.session);
  return "stopped";
}

export async function renewCopy(
  client: CloudClient,
  copy: CloudCopy,
  now: () => number = Date.now,
): Promise<"stopped" | "kept"> {
  try {
    return await renewOn(client, copy, now);
  } catch (error) {
    if (isAsleep(error)) return "stopped";
    throw error;
  }
}
