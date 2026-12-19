import { z } from "zod";
import { CloudRefusal, type CloudSend } from "../cloud/cloud-client.ts";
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
    if (!answer.ok) throw new CloudRefusal(answer.status, reasonOf(text));
    return text;
  };
}
