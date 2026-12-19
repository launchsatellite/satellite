import { z } from "zod";
import {
  bridgeRequests,
  type BridgeErrorCode,
  type BridgeResult,
} from "../shared/bridge-contract.ts";
import { visibleText } from "../shared/visible-text.ts";
import { CloudTrouble, type CloudClient } from "./cloud-client.ts";
import { problemChars, type AskedChannel } from "./kit-calls.ts";
import { callKit } from "./kit-upload.ts";

const askMs = 60_000;
const failureCode: z.ZodType<BridgeErrorCode> = z.enum([
  "unknown-channel",
  "invalid-request",
  "not-found",
  "tool-missing",
  "limit",
  "refused",
  "failed",
]);
const said = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), value: z.unknown() }),
  z.strictObject({
    ok: z.literal(false),
    error: z.strictObject({ code: failureCode, message: z.string() }),
  }),
]);

function resultOf(channel: AskedChannel, text: string): BridgeResult<unknown> | undefined {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return undefined;
  }
  const read = said.safeParse(answer);
  if (!read.success) return undefined;
  if (!read.data.ok) {
    const { code, message } = read.data.error;
    return { ok: false, error: { code, message: visibleText(message.slice(0, problemChars)) } };
  }
  const value = bridgeRequests[channel].response.safeParse(read.data.value);
  return value.success ? { ok: true, value: value.data } : undefined;
}

export async function askCopy(
  client: CloudClient,
  session: string,
  channel: AskedChannel,
  request: unknown,
): Promise<BridgeResult<unknown>> {
  const { exitCode, stdout } = await callKit(client, session, "ask", { channel, request }, askMs);
  const result = exitCode === 0 ? resultOf(channel, stdout) : undefined;
  if (result === undefined) throw new CloudTrouble("That copy's answer couldn't be read.");
  return result;
}
