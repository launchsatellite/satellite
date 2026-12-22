import { z } from "zod";
import { CloudRefusal, stoppedStatus, type CloudSend } from "../cloud/cloud-client.ts";
import { vercelId } from "../cloud/cloud-copy.ts";
import { boundedText } from "./bounded-text.ts";

export interface ProjectPass {
  readonly token: string;
  readonly project: string;
  readonly team: string;
}

const api = "https://api.vercel.com";
const answerMs = 30_000;
const answerBytes = 16 * 1024 * 1024;
const tokenShape = z
  .string()
  .max(8192)
  .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/);
const claims = z.object({ project_id: vercelId, owner_id: vercelId });
const refusal = z.object({ error: z.object({ message: z.string().max(300) }) });
const stoppingStatus = 422;
const stopping = z.object({
  error: z.object({ code: z.enum(["sandbox_stopping", "sandbox_snapshotting"]) }),
});

export function projectPass(header: unknown): ProjectPass {
  const token = tokenShape.parse(header);
  const payload = Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8");
  const { project_id: project, owner_id: team } = claims.parse(JSON.parse(payload));
  const own = process.env["VERCEL_PROJECT_ID"];
  if (own !== undefined && own !== "" && own !== project) {
    throw new Error("That token belongs to another project.");
  }
  return { token, project, team };
}

function reasonOf(text: string): string {
  try {
    return refusal.parse(JSON.parse(text)).error.message;
  } catch {
    return "Vercel refused that.";
  }
}

function statusOf(status: number, text: string): number {
  if (status !== stoppingStatus) return status;
  try {
    return stopping.safeParse(JSON.parse(text)).success ? stoppedStatus : status;
  } catch {
    return status;
  }
}

export function waitOf(retryAfter: string | null): number | null {
  if (retryAfter === null) return null;
  if (/^\d{1,7}$/.test(retryAfter)) return Number(retryAfter) * 1000;
  const at = Date.parse(retryAfter);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

export function fetchSender({ token, team }: ProjectPass, fetcher = fetch): CloudSend {
  return async ({ method, path, query = {}, body, timeoutMs = answerMs, signal }) => {
    const limit = AbortSignal.timeout(timeoutMs);
    const address = new URL(path, api);
    address.search = new URLSearchParams({ ...query, teamId: team }).toString();
    const answer = await fetcher(address, {
      method,
      redirect: "error",
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal === undefined ? limit : AbortSignal.any([signal, limit]),
    });
    const text = await boundedText(answer.body, answerBytes);
    if (text === undefined) throw new Error("Vercel answered with more than Satellite reads.");
    if (!answer.ok) {
      const waitMs = waitOf(answer.headers.get("retry-after"));
      throw new CloudRefusal(statusOf(answer.status, text), reasonOf(text), waitMs);
    }
    return text;
  };
}
