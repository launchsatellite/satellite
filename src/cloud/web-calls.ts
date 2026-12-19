import { z } from "zod";
import type { BridgeErrorCode } from "../shared/bridge-contract.ts";
import { deckId, vercelId, type CloudCopy } from "./cloud-copy.ts";
import { askedChannel, kitCalls } from "./kit-calls.ts";
import { unpushedChars } from "./unpushed-work.ts";

export type WebCall = z.output<typeof webCall>;
export type WebCopy = Omit<CloudCopy, "installed" | "confined" | "saved">;
export type WebCode = BridgeErrorCode | "asleep" | "changed" | "unconfirmed";
export type WebAnswer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: WebCode; readonly message: string } };

export const webPath = "/api";
export const webHeader = "x-satellite";
const copy = z.union([z.uuid(), z.literal(deckId)]);
const seen = {
  copy,
  state: z.enum(["on", "waking", "stopping", "asleep", "failed"]),
  session: vercelId,
};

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
    unpushed: z.string().max(unpushedChars),
  }),
]);
