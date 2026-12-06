import { z } from "zod";

export const viewLimits = {
  textChars: 1024 * 1024,
  urlChars: 2048,
  nameChars: 64,
  callsAtOnce: 32,
};

export type ViewErrorCode = "invalid" | "no-project" | "limit" | "not-found" | "refused" | "failed";

const shared = z.boolean().optional();
const project = z.uuid().optional();
const name = z.string().min(1).max(viewLimits.nameChars);
const text = z.string().max(viewLimits.textChars);
const callId = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

function call<const M extends string, P extends z.ZodType>(method: M, params: P) {
  return z.strictObject({
    satellite: z.literal(1),
    kind: z.literal("call"),
    id: callId,
    method: z.literal(method),
    params,
  });
}

export const viewCall = z.discriminatedUnion("method", [
  call("context", z.strictObject({})),
  call("store.read", z.strictObject({ name, shared, project })),
  call("store.write", z.strictObject({ name, text, shared, project })),
  call("store.list", z.strictObject({ shared, project })),
  call("store.remove", z.strictObject({ name, shared, project })),
  call("open", z.strictObject({ url: z.string().min(1).max(viewLimits.urlChars) })),
  call("helper.send", z.strictObject({ text })),
  call("helper.restart", z.strictObject({})),
]);

export const oversizeWrite = z.looseObject({
  satellite: z.literal(1),
  kind: z.literal("call"),
  id: callId,
  method: z.literal("store.write"),
  params: z.looseObject({ text: z.string().min(viewLimits.textChars + 1) }),
});

export const viewReady = z.strictObject({ satellite: z.literal(1), kind: z.literal("ready") });

export const viewHidden = z.strictObject({ satellite: z.literal(1), kind: z.literal("hidden") });

export const viewCallId = z.object({
  satellite: z.literal(1),
  kind: z.literal("call"),
  id: callId,
});

export type ViewCall = z.output<typeof viewCall>;

export interface ViewContext {
  project: { id: string; name: string; folder: string } | null;
  workspace: { name: string; folder: string; branch: string | null } | null;
}

export interface ViewTheme {
  type: "light" | "dark";
  tokens: Record<string, string>;
}

export interface ViewStoreChange {
  name: string;
  shared: boolean;
  project: string | null;
}

export type ViewEventName = "context" | "theme" | "store" | "hide" | "helper" | "helper-exit";

export type ParentMessage =
  | {
      satellite: 1;
      kind: "init";
      extensionId: string;
      viewId: string;
      apiVersion: 1;
      context: ViewContext;
      theme: ViewTheme;
      helper: boolean;
    }
  | { satellite: 1; kind: "result"; id: number; ok: true; value: unknown }
  | {
      satellite: 1;
      kind: "result";
      id: number;
      ok: false;
      error: { code: ViewErrorCode; message: string };
    }
  | { satellite: 1; kind: "event"; name: ViewEventName; payload: unknown };
