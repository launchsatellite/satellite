import { z } from "zod";
import { CloudRefusal, type CloudSend } from "../cloud/cloud-client.ts";
import { vercelId } from "../cloud/cloud-copy.ts";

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
  return { token, project, team };
}

function reasonOf(text: string): string {
  try {
    return refusal.parse(JSON.parse(text)).error.message;
  } catch {
    return "Vercel refused that.";
  }
}

async function boundedText(answer: Response): Promise<string> {
  const reader: ReadableStreamDefaultReader<Uint8Array> | undefined = answer.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const part = await reader?.read();
    if (part === undefined || part.done) return text + decoder.decode();
    size += part.value.byteLength;
    if (size > answerBytes) {
      await reader?.cancel();
      throw new Error("Vercel answered with more than Satellite reads.");
    }
    text += decoder.decode(part.value, { stream: true });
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
    const text = await boundedText(answer);
    if (!answer.ok) throw new CloudRefusal(answer.status, reasonOf(text));
    return text;
  };
}
