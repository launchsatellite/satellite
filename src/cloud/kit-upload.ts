import { createHash } from "node:crypto";
import { brotliCompressSync } from "node:zlib";
import { CloudRefusal, type CloudClient, type CommandResult } from "./cloud-client.ts";
import { copyHome, kitArguments, kitCalls, kitPath, type KitVerb } from "./kit-calls.ts";
import type { z } from "zod";

export interface Kit {
  readonly version: string;
  readonly packed: string;
}

const uploadMs = 30_000;
const lookMs = 10_000;
const chunkChars = 60_000;
const unpack = `const{linkSync,mkdirSync,renameSync,unlinkSync,writeFileSync}=require("node:fs"),{dirname}=require("node:path");const[to,how,...parts]=process.argv.slice(1);mkdirSync(dirname(to),{recursive:true,mode:448});const next=to+"."+process.pid;writeFileSync(next,require("node:zlib").brotliDecompressSync(Buffer.from(parts.join(""),"base64")),{mode:384});if(how==="replace")renameSync(next,to);else{try{linkSync(next,to)}catch(e){if(e.code!=="EEXIST")throw e}unlinkSync(next)}`;

export function packKit(source: Buffer): Kit {
  return {
    version: createHash("sha256").update(source).digest("hex"),
    packed: brotliCompressSync(source).toString("base64"),
  };
}

export async function uploadKit(
  client: Pick<CloudClient, "execute">,
  session: string,
  kit: Kit,
  how: "replace" | "if-missing" = "replace",
): Promise<void> {
  const parts = kit.packed.match(new RegExp(`.{1,${String(chunkChars)}}`, "g")) ?? [];
  const result = await client.execute(session, {
    command: "node",
    args: ["-e", unpack, kitPath, how, ...parts],
    timeoutMs: uploadMs,
  });
  if (result.exitCode !== 0) throw new Error("Satellite couldn't put its script into that copy.");
}

export async function lacksKit(client: CloudClient, session: string): Promise<boolean> {
  const { exitCode } = await client.execute(session, {
    command: "test",
    args: ["-e", kitPath],
    timeoutMs: lookMs,
  });
  return exitCode === 1;
}

export async function callKit<V extends KitVerb>(
  client: CloudClient,
  session: string,
  verb: V,
  call: z.input<(typeof kitCalls)[V]>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<CommandResult> {
  const running = client.execute(session, {
    command: "node",
    args: [kitPath, ...kitArguments(verb, call)],
    folder: copyHome,
    timeoutMs,
    ...(signal === undefined ? {} : { signal }),
  });
  return running.catch((error: unknown) => {
    const quotes = error instanceof CloudRefusal && error.status > 0 && error.status !== 401;
    if (!quotes) throw error;
    throw new CloudRefusal(error.status, `Error ${String(error.status)}.`, error.waitMs);
  });
}
