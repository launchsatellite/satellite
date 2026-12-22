import { z } from "zod";
import {
  agentId,
  agentKey,
  bridgeErrorCode,
  bridgeLimits,
  bridgeRequests,
  setupShape,
  tuneShape,
  tunesSomething,
  variablesShape,
} from "../shared/bridge-contract.ts";
import { cloudHost, isSeenNetwork } from "../shared/cloud-choices.ts";
import { githubRepository } from "../shared/extensions/official.ts";
import { copySize, deckId, quietTime, vercelId, type CloudCopy } from "./cloud-copy.ts";
import { askedChannel, kitCalls } from "./kit-calls.ts";

export type WebCall = z.output<typeof webCall>;
export type WebCopy = Omit<CloudCopy, "installed" | "saved">;
export type WebBase = z.output<typeof webBase>;
export type WebCode = z.output<typeof webCode>;
export type WebAnswer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: WebCode; readonly message: string } };

export const webHeader = "x-satellite";
export const webVersionHeader = "x-satellite-version";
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
  "unprepared",
]);

export const addedRepository = githubRepository.refine((name) => !/\.git$/i.test(name));
export const webCall = z.discriminatedUnion("call", [
  z.strictObject({ call: z.literal("list") }),
  z.strictObject({
    call: z.literal("report"),
    copy,
    session: vercelId,
    since: kitCalls.report.shape.since,
  }),
  z.strictObject({
    call: z.literal("ask"),
    copy,
    session: vercelId,
    channel: askedChannel,
    request: z.unknown(),
  }),
  z.strictObject({ call: z.literal("key"), copy, session: vercelId, ...kitCalls.key.shape }),
  z.strictObject({ call: z.literal("close"), copy, session: vercelId, ...kitCalls.close.shape }),
  z.strictObject({ call: z.literal("pass"), copy, session: vercelId }),
  z.strictObject({ call: z.literal("stop"), ...seen }),
  z.strictObject({ call: z.literal("wake"), ...seen }),
  z.strictObject({ call: z.literal("restart"), ...seen }),
  z.strictObject({ call: z.literal("resize"), ...seen, size: copySize }),
  z.strictObject({ call: z.literal("retry"), ...seen, copy: z.uuid() }),
  z.strictObject({
    call: z.literal("remove"),
    ...seen,
    unpushed: bridgeRequests["cloud.act"].request.shape.unpushed,
    gone: z.boolean().optional(),
  }),
  z
    .strictObject({
      ...tuneShape,
      call: z.literal("tune"),
      ...seen,
    })
    .refine(tunesSomething)
    .refine(isSeenNetwork),
  z.strictObject({
    ...setupShape,
    ...{ call: z.literal("setup"), state: copyState, session: vercelId, madeAt },
  }),
  z.strictObject({
    ...variablesShape,
    ...{ call: z.literal("variables"), state: copyState, session: vercelId, madeAt },
  }),
  z.strictObject({ call: z.literal("base") }),
  z.strictObject({
    call: z.literal("add"),
    ...bridgeRequests["cloud.add"].request.shape,
    repository: addedRepository,
  }),
  z.strictObject({ call: z.literal("add-deck") }),
]);

export const webPlan = z.enum(["hobby", "pro", "enterprise"]).nullable();
export const webBase = z.strictObject({
  ready: z.boolean(),
  agents: z.array(agentId).max(agentId.options.length),
  plan: webPlan,
});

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
  confined: z.boolean(),
  changedAt: z.number(),
  madeAt,
  limitMs: z.number(),
  deletedAt: z.int().nonnegative().nullable(),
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
