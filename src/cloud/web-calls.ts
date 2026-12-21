import { z } from "zod";
import {
  agentKey,
  bridgeErrorCode,
  bridgeLimits,
  bridgeRequests,
} from "../shared/bridge-contract.ts";
import { cloudHost } from "../shared/cloud-choices.ts";
import { githubRepository } from "../shared/extensions/official.ts";
import { deckId, quietTime, vercelId, type CloudCopy } from "./cloud-copy.ts";
import { askedChannel, kitCalls } from "./kit-calls.ts";

export type WebCall = z.output<typeof webCall>;
export type WebCopy = Omit<CloudCopy, "installed" | "confined" | "saved">;
export type WebCode = z.output<typeof webCode>;
export type WebAnswer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: WebCode; readonly message: string } };

export const webHeader = "x-satellite";
const copy = z.union([z.uuid(), z.literal(deckId)]);
const copyState = z.enum(["on", "waking", "stopping", "asleep", "failed"]);
const madeAt = z.int().nonnegative();
const seen = { copy, state: copyState, session: vercelId, madeAt };
const webCode = z.enum([
  ...bridgeErrorCode.options,
  "asleep",
  "changed",
  "unconfirmed",
  "copy-refused",
]);

export const webCall = z.discriminatedUnion("call", [
  z.strictObject({ call: z.literal("list") }),
  z.strictObject({ call: z.literal("report"), copy, since: kitCalls.report.shape.since }),
  z.strictObject({
    call: z.literal("ask"),
    copy,
    channel: askedChannel,
    request: z.unknown(),
  }),
  z.strictObject({ call: z.literal("key"), copy, ...kitCalls.key.shape }),
  z.strictObject({ call: z.literal("close"), copy, ...kitCalls.close.shape }),
  z.strictObject({ call: z.literal("pass"), copy }),
  z.strictObject({ call: z.literal("stop"), ...seen }),
  z.strictObject({ call: z.literal("wake"), ...seen }),
  z.strictObject({
    call: z.literal("remove"),
    ...seen,
    unpushed: bridgeRequests["cloud.act"].request.shape.unpushed,
  }),
]);

export const webCopy = z.strictObject({
  kind: z.enum(["project", "deck"]),
  id: copy,
  repository: githubRepository.nullable(),
  agent: agentKey,
  quiet: quietTime,
  keep: z.boolean(),
  unpushed: z.string().max(200),
  state: copyState,
  session: vercelId,
  size: z.number().positive(),
  region: z.string().max(20),
  network: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("anywhere") }),
    z.strictObject({ kind: z.literal("listed"), hosts: z.array(cloudHost) }),
  ]),
  changedAt: z.number(),
  madeAt,
  limitMs: z.number(),
  deletedAt: z.number().nullable(),
}) satisfies z.ZodType<WebCopy>;

export function webAnswer<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion("ok", [
    z.strictObject({ ok: z.literal(true), value }),
    z.strictObject({
      ok: z.literal(false),
      error: z.strictObject({
        code: webCode,
        message: z.string().max(bridgeLimits.messageChars),
      }),
    }),
  ]);
}
