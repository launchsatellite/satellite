import { z } from "zod";
import {
  bridgeRequests,
  type BridgeResponse,
  type WorkspaceRef,
} from "../shared/bridge-contract.ts";
import { visibleText } from "../shared/visible-text.ts";
import { CloudTrouble, type CloudClient } from "./cloud-client.ts";
import { viewableDiff, viewableFile } from "./copy-file.ts";
import { problemChars, type AskedChannel } from "./kit-calls.ts";
import { callKit } from "./kit-upload.ts";

const askMs = 60_000;
const said = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), value: z.unknown() }),
  z.strictObject({
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);

export class CopyRefusal extends Error {
  readonly isGone: boolean;

  constructor(code: string, message: string) {
    super(message);
    this.isGone = code === "not-found";
  }
}

function answerIn(text: string): z.output<typeof said> | undefined {
  try {
    return said.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

export async function askCopy(
  client: CloudClient,
  session: string,
  channel: AskedChannel,
  request: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  const { exitCode, stdout } = await callKit(
    client,
    session,
    "ask",
    { channel, request },
    askMs,
    signal,
  );
  const answer = exitCode === 0 ? answerIn(stdout) : undefined;
  if (answer?.ok === false) {
    const { code, message } = answer.error;
    throw new CopyRefusal(code, visibleText(message.slice(0, problemChars)));
  }
  const value = bridgeRequests[channel].response.safeParse(answer?.value);
  if (!value.success) throw new CloudTrouble("That copy's answer couldn't be read.");
  if (channel === "files.read") {
    return viewableFile(bridgeRequests[channel].response.parse(value.data));
  }
  if (channel === "changes.file") {
    return viewableDiff(bridgeRequests[channel].response.parse(value.data));
  }
  return value.data;
}

export function processesOf(copy: string, value: unknown): BridgeResponse<"cloud.processes"> {
  const { at, rows, more } = bridgeRequests["processes.list"].response.parse(value);
  const here = ({ workspace }: WorkspaceRef) => ({ projectId: copy, workspace });
  return {
    at,
    rows: rows.map((row) => ({
      ...{ ...row, workspace: here(row.workspace) },
      ports: row.ports.map(({ port }) => ({ port, url: null })),
    })),
    more: more.map((one) => ({ ...one, workspace: here(one.workspace) })),
  };
}
