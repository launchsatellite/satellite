import { CloudRefusal, type CloudClient } from "./cloud-client.ts";
import { copySize, minuteMs, quietMs, unpushedTag, type CloudCopy } from "./cloud-copy.ts";
import { copyReport, type CopyReport } from "./kit-calls.ts";
import { callKit } from "./kit-upload.ts";

export type Renewal = { readonly kind: "stop" } | { readonly kind: "extend"; readonly ms: number };

const leaseMs = 20 * minuteMs;
const reportMs = 30_000;

export function renewalOf(
  quiet: CloudCopy["quiet"],
  run: { readonly startedAt: number; readonly endsAt: number },
  report: Pick<CopyReport, "at" | "activeAt" | "sessions">,
  now: number,
): Renewal {
  const works = report.sessions.some((one) => one.state === "running" && one.status === "working");
  const idleMs = Math.max(0, report.at - report.activeAt);
  const lastWork = Math.max(run.startedAt, now - idleMs);
  if (!works && now - lastWork >= quietMs[quiet]) return { kind: "stop" };
  return { kind: "extend", ms: Math.max(0, leaseMs - (run.endsAt - now)) };
}

export async function readReport(client: CloudClient, session: string): Promise<CopyReport> {
  const { exitCode, stdout } = await callKit(
    client,
    session,
    "report",
    { since: null, waitMs: 0 },
    reportMs,
  );
  if (exitCode !== 0) throw new Error("That copy's report couldn't be read.");
  return copyReport.parse(JSON.parse(stdout));
}

async function noteUnpushed(
  client: CloudClient,
  copy: CloudCopy,
  report: CopyReport,
): Promise<void> {
  const unpushed = unpushedTag(report.unpushed);
  const size = copySize.safeParse(copy.size);
  if (unpushed === copy.unpushed || report.step !== "ready" || !size.success) return;
  await client.change(copy, { ...copy, unpushed }, { ...copy, size: size.data });
}

export async function renewCopy(
  client: CloudClient,
  copy: CloudCopy,
  now: () => number = Date.now,
): Promise<"stopped" | "kept"> {
  const [run, report] = await Promise.all([
    client.run(copy.session),
    readReport(client, copy.session),
  ]);
  const renewal = renewalOf(copy.quiet, run, report, now());
  if (renewal.kind === "extend" && renewal.ms >= minuteMs) {
    try {
      await client.extend(copy.session, renewal.ms);
    } catch (error) {
      if (!(error instanceof CloudRefusal && error.status === 400)) throw error;
    }
  }
  await noteUnpushed(client, copy, report);
  if (renewal.kind === "extend") return "kept";
  await client.stop(copy.session);
  return "stopped";
}
