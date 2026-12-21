import { CloudRefusal, type CloudClient, CloudTrouble } from "./cloud-client.ts";
import { minuteMs, unpushedSoFar, unpushedTag, type CloudCopy } from "./cloud-copy.ts";
import { quietAt } from "./copy-quiet.ts";
import { copyReport, reportWaitMs, unprepared, type CopyReport } from "./kit-calls.ts";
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
  const sleepsAt = quietAt(quiet, run.startedAt, report, now);
  if (sleepsAt !== null && now >= sleepsAt) return { kind: "stop" };
  return { kind: "extend", ms: Math.max(0, leaseMs - (run.endsAt - now)) };
}

function reportOf(text: string): CopyReport | undefined {
  try {
    return copyReport.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

export class UnpreparedCopy extends CloudTrouble {}

export async function readReport(
  client: CloudClient,
  session: string,
  since: string | null = null,
): Promise<CopyReport> {
  const waitMs = since === null ? 0 : reportWaitMs;
  const { exitCode, stdout, stderr } = await callKit(
    client,
    session,
    "report",
    { since, waitMs },
    waitMs + reportMs,
  );
  const read = exitCode === 0 && stdout.length <= reportChars ? reportOf(stdout) : undefined;
  if (read !== undefined) return read;
  if (stderr.trim().split("\n").at(-1) === unprepared)
    throw new UnpreparedCopy("That copy's report couldn't be read.");
  throw new CloudTrouble("That copy's report couldn't be read.");
}

function isAsleep(error: unknown): boolean {
  return error instanceof CloudRefusal && error.status === 410;
}

async function note(client: CloudClient, copy: CloudCopy, unpushed: string): Promise<void> {
  if (unpushed === copy.unpushed) return;
  const latest = (await client.list()).find(({ session }) => session === copy.session);
  if (latest !== undefined) await client.noteUnpushed(latest, unpushed);
}

export async function stopNoted(
  client: CloudClient,
  copy: CloudCopy,
  left: string,
  isWorking: boolean,
): Promise<void> {
  const soFar = unpushedSoFar(left);
  await note(client, copy, soFar);
  const isStopped = await client.stop(copy.session);
  if (!isStopped || isWorking) return;
  try {
    await note(client, { ...copy, unpushed: soFar }, left);
  } catch (error) {
    const status = error instanceof CloudRefusal ? ` ${String(error.status)}` : "";
    console.error(`Satellite couldn't finish the note of a stopped copy.${status}`);
  }
}

async function reportOrNote(client: CloudClient, copy: CloudCopy): Promise<CopyReport> {
  try {
    return await readReport(client, copy.session);
  } catch (error) {
    if (!isAsleep(error)) await note(client, copy, unpushedSoFar(copy.unpushed));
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
  const left = report.step === "ready" ? unpushedTag(report.unpushed) : copy.unpushed;
  if (renewal.kind === "stop") {
    await stopNoted(client, copy, left, false);
    return "stopped";
  }
  if (report.step === "ready") await note(client, copy, unpushedSoFar(left));
  return "kept";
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
