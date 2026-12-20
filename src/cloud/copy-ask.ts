import { z } from "zod";
import { bridgeRequests } from "../shared/bridge-contract.ts";
import { visibleText } from "../shared/visible-text.ts";
import { CloudTrouble, type CloudClient } from "./cloud-client.ts";
import { problemChars, type AskedChannel } from "./kit-calls.ts";
import { callKit } from "./kit-upload.ts";

const askMs = 60_000;
const said = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), value: z.unknown() }),
  z.strictObject({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
]);

export class CopyRefusal extends Error {}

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
): Promise<unknown> {
  const { exitCode, stdout } = await callKit(client, session, "ask", { channel, request }, askMs);
  const answer = exitCode === 0 ? answerIn(stdout) : undefined;
  if (answer?.ok === false) {
    throw new CopyRefusal(visibleText(answer.error.message.slice(0, problemChars)));
  }
  const value = bridgeRequests[channel].response.safeParse(answer?.value);
  if (!value.success) throw new CloudTrouble("That copy's answer couldn't be read.");
  return value.data;
}
