import { agentId, bridgeRequests } from "../shared/bridge-contract.ts";
import {
  CloudRefusal,
  CloudTrouble,
  createCloudClient,
  type CloudClient,
  type CommandResult,
} from "../cloud/cloud-client.ts";
import {
  deckId as deckCopy,
  type CloudCopy,
  type CopySize,
  type CopyState,
} from "../cloud/cloud-copy.ts";
import { filesGoneAt } from "../shared/cloud-choices.ts";
import { deckId } from "../shared/deck.ts";
import { z } from "zod";
import { fitsAct, isFree, movedOn, needsPro } from "../cloud/act-rules.ts";
import {
  ActRefusal,
  asSaved,
  checkHeld,
  freshCopy,
  LeftAwake,
  removeCopy,
  resizeCopy,
  restartCopy,
  retryCopy,
  savedEnd,
  stopCopy,
  tuneCopy,
  wakeCopy,
  type ActTrouble,
} from "../cloud/copy-acts.ts";
import { deckCall, prepareMs } from "../cloud/copy-make.ts";
import { askCopy, CopyRefusal, processesOf } from "../cloud/copy-ask.ts";
import { placeOf } from "../cloud/copy-view.ts";
import { readReport, UnpreparedCopy } from "../cloud/copy-renewal.ts";
import { isWithin, newNetwork } from "../cloud/network.ts";
import type { CopyReport } from "../cloud/kit-calls.ts";
import { callKit, lacksKit, uploadKit } from "../cloud/kit-upload.ts";
import {
  webCall,
  webPlan,
  webVersionHeader,
  type WebAnswer,
  type WebBase,
  type WebCall,
  type WebCode,
  type WebCopy,
} from "../cloud/web-calls.ts";
import { addCopy, addDeck } from "./add-copy.ts";
import { behindLogin, guardedBody, WebRefusal } from "./guard.ts";
import { fetchSender, projectPass, type ProjectPass } from "./vercel-fetch.ts";

const tellMs = 30_000;
const actMs = 180_000;
const changeMs = 30_000;
const lateNames: ReadonlySet<string> = new Set(["TimeoutError", "AbortError"]);
const gone = "That copy is gone.";
const placed = z.looseObject({ workspace: z.looseObject({ projectId: z.string() }) });
const done = { ok: true, value: null } as const;
const savedReads = 4;
const savedEnds = new Map<string, number>();
const troubles: Readonly<Record<ActTrouble, readonly [number, WebCode]>> = {
  gone: [404, "not-found"],
  changed: [409, "changed"],
  unconfirmed: [502, "unconfirmed"],
};

function wrongShape(): WebRefusal {
  return new WebRefusal(
    400,
    "invalid-request",
    "Satellite refused a request with the wrong shape.",
  );
}

function clientOf(pass: ProjectPass): CloudClient {
  const client = createCloudClient(fetchSender(pass), pass.project);
  return {
    ...client,
    list: (signal) =>
      client.list(signal).catch((error: unknown) => {
        if (!(error instanceof CloudRefusal && error.status === 404)) throw error;
        throw new CloudTrouble("Vercel couldn't find the project satellite-cloud.");
      }),
  };
}

function shown(copy: CloudCopy): WebCopy {
  const { kind, id, repository, agent, quiet, keep, unpushed, state, session } = copy;
  const { size, region, network, confined, changedAt, madeAt, limitMs, deletedAt } = copy;
  return {
    ...{ kind, id, repository, agent, quiet, keep, unpushed, state, session },
    ...{ size, region, network, confined, changedAt, madeAt, limitMs, deletedAt },
  };
}

async function savedEndOf(
  client: CloudClient,
  copy: CloudCopy,
): Promise<number | null | undefined> {
  const now = Date.now();
  for (const [saved, end] of savedEnds) if (end <= now) savedEnds.delete(saved);
  const known = copy.saved === null ? undefined : savedEnds.get(copy.saved);
  if (known !== undefined) return known;
  const end = await savedEnd(client, copy);
  if (copy.saved !== null && typeof end === "number" && end > now) savedEnds.set(copy.saved, end);
  return end;
}

async function withSaved(client: CloudClient, copies: readonly CloudCopy[]): Promise<CloudCopy[]> {
  const read = [...copies];
  const waiting = copies.entries();
  const reader = async () => {
    for (const [at, copy] of waiting)
      read[at] = await asSaved(copy, (one) => savedEndOf(client, one));
  };
  await Promise.all(Array.from({ length: savedReads }, reader));
  return read;
}

async function copiesOf(client: CloudClient): Promise<CloudCopy[]> {
  return (await client.list()).filter(({ kind }) => kind !== "base");
}

async function copyOn(client: CloudClient, id: string): Promise<CloudCopy> {
  const copy = (await copiesOf(client)).find((one) => one.id === id);
  if (copy === undefined) throw new ActRefusal("gone", gone);
  if (copy.state !== "on") throw new WebRefusal(409, "asleep", "That copy isn't on.");
  return copy;
}

async function sessionOn(client: CloudClient, id: string): Promise<string> {
  return (await copyOn(client, id)).session;
}

function planNow(): WebBase["plan"] {
  return webPlan.catch(null).parse(process.env["SATELLITE_PLAN"]);
}

function checkPlan(size: CopySize | undefined, quiet?: CloudCopy["quiet"]): void {
  if (isFree(planNow()) && (size === 8 || quiet === "2h")) {
    throw new WebRefusal(422, "refused", needsPro);
  }
}

async function baseOf(client: CloudClient): Promise<WebBase> {
  const base = (await client.list()).find(({ kind }) => kind === "base");
  const agents = agentId.options.filter((agent) => base?.installed[agent] !== undefined);
  return { ready: agents.length > 0, agents, plan: planNow() };
}

const unfinished = "This copy didn't finish setting up. Try again, or remove it.";

async function reportOf(
  client: CloudClient,
  { kind, network, session }: CloudCopy,
  since: string | null,
): Promise<CopyReport> {
  const read = () => readReport(client, session, since);
  const trouble = (error: unknown) => {
    if (error instanceof CloudTrouble) return error;
    throw error;
  };
  let failed: CloudTrouble;
  try {
    return await read();
  } catch (error) {
    failed = trouble(error);
  }
  if (await lacksKit(client, session)) {
    await uploadKit(client, session, satelliteKit, "if-missing");
    try {
      return await read();
    } catch (error) {
      failed = trouble(error);
    }
  }
  if (kind === "project" && failed instanceof UnpreparedCopy) {
    throw new WebRefusal(409, "unprepared", unfinished);
  }
  const isDeck = kind === "deck" && isWithin(network, newNetwork);
  if (!isDeck || !(failed instanceof UnpreparedCopy)) throw failed;
  await callKit(client, session, "prepare", deckCall, prepareMs);
  return read();
}

async function isStuck(client: CloudClient, session: string): Promise<boolean> {
  return readReport(client, session).then(
    ({ step }) => step === "failed",
    (error: unknown) => {
      if (error instanceof UnpreparedCopy) return true;
      throw error;
    },
  );
}

function requestInside(copy: string, request: unknown): unknown {
  const { data } = placed.safeParse(request);
  if (data === undefined) return request;
  const projectId = copy === deckCopy ? deckId : copy;
  return { ...data, workspace: { ...data.workspace, projectId } };
}

async function answerOfCopy(
  client: CloudClient,
  asked: Extract<WebCall, { call: "ask" }>,
): Promise<unknown> {
  const { copy, channel, request } = asked;
  const session = await heldSession(client, asked);
  const value = await askCopy(client, session, channel, requestInside(copy, request)).catch(
    (error: unknown) => {
      if (channel === "processes.stop" && error instanceof CopyRefusal && error.isGone) return {};
      throw error;
    },
  );
  if (channel !== "processes.list") return value;
  return processesOf(placeOf({ kind: copy === deckCopy ? "deck" : "project", id: copy }), value);
}

function unread(): string {
  return "That copy's report couldn't be read.";
}

async function saidAsleep(
  client: CloudClient,
  { copy: id, state, session }: Extract<WebCall, { call: "restart" | "resize" }>,
  size: number,
  error: unknown,
): Promise<never> {
  if (state !== "on" || error instanceof ActRefusal || error instanceof CloudTrouble) throw error;
  const now = await client.list().then(
    (copies) => copies.find((one) => one.id === id),
    () => undefined,
  );
  if (now?.state !== "asleep" || now.session !== session) throw error;
  throw new CloudTrouble(
    now.size === size
      ? "That copy stopped but didn't start again. It's asleep now, so you can wake it."
      : "That copy stopped but kept its old size. It's asleep now, so you can wake it or change the size again.",
  );
}

async function change(sent: Promise<CommandResult>): Promise<void> {
  if ((await sent).exitCode === 0) return;
  throw new CloudTrouble("That copy couldn't take the change. Try again.");
}

async function act(
  client: CloudClient,
  asked: Extract<WebCall, { state: CopyState }>,
): Promise<WebAnswer<null>> {
  const { call, copy: id, state, session, madeAt } = asked;
  const fits = call === "retry" ? state === "on" : fitsAct(call, state);
  if (!fits) throw new ActRefusal("changed", movedOn);
  if (call === "resize") checkPlan(asked.size);
  const signal = AbortSignal.timeout(actMs);
  const seen = { id, state, session, madeAt };
  const copy = await freshCopy(client, seen, call === "remove", signal);
  const one = { copy, report: null, problem: null };
  const wake = (asleep: CloudCopy) => wakeCopy(client, asleep, signal);
  switch (call) {
    case "stop":
      await stopCopy(client, one, unread);
      break;
    case "wake":
      await wake(copy);
      break;
    case "restart":
      await restartCopy(client, one, wake, unread, signal).catch((error: unknown) =>
        saidAsleep(client, asked, copy.size, error),
      );
      break;
    case "resize":
      await resizeCopy(client, one, asked.size, wake, unread, signal).catch((error: unknown) =>
        saidAsleep(client, asked, asked.size, error),
      );
      break;
    case "retry":
      if (!(await isStuck(client, copy.session))) throw new ActRefusal("changed", movedOn);
      await retryCopy(client, copy);
      break;
    case "tune": {
      const { quiet, keep, network, seenNetwork } = asked;
      if (quiet !== copy.quiet) checkPlan(undefined, quiet);
      await tuneCopy(client, copy, { quiet, keep, network, seenNetwork }, wake, unread, signal);
      break;
    }
    case "setup":
      await checkHeld(client, session, { setup: asked.seenSetup });
      await change(callKit(client, session, call, { setup: asked.setup }, changeMs, signal));
      break;
    case "variables": {
      const { variables, seenVariables } = asked;
      await checkHeld(client, session, { variables: seenVariables });
      await change(callKit(client, session, call, { variables }, changeMs, signal));
      break;
    }
    case "remove":
      if (
        asked.gone === true &&
        (await savedEnd(client, copy).catch(() => undefined)) !== filesGoneAt
      ) {
        throw new ActRefusal("changed", movedOn);
      }
      await removeCopy(client, one, asked.unpushed, unread, signal);
  }
  return done;
}

async function heldSession(
  client: CloudClient,
  { copy, session }: { readonly copy: string; readonly session: string },
): Promise<string> {
  if ((await sessionOn(client, copy)) !== session) throw new ActRefusal("changed", movedOn);
  return session;
}

async function tell(
  client: CloudClient,
  asked: Extract<WebCall, { call: "key" | "close" }>,
  send: (session: string) => Promise<CommandResult>,
): Promise<WebAnswer<null>> {
  const { exitCode } = await send(await heldSession(client, asked));
  if (exitCode !== 0) throw new CloudTrouble("That copy couldn't do that.");
  return done;
}

async function resultOf(client: CloudClient, asked: WebCall): Promise<WebAnswer<unknown>> {
  switch (asked.call) {
    case "list": {
      const copies = await withSaved(client, await copiesOf(client));
      return { ok: true, value: copies.map(shown) };
    }
    case "report": {
      const copy = await copyOn(client, asked.copy);
      if (copy.session !== asked.session) throw new ActRefusal("changed", movedOn);
      return { ok: true, value: await reportOf(client, copy, asked.since) };
    }
    case "ask":
      return { ok: true, value: await answerOfCopy(client, asked) };
    case "key": {
      const { id, name, since } = asked;
      return tell(client, asked, (session) =>
        callKit(client, session, "key", { id, name, since }, tellMs),
      );
    }
    case "close": {
      const { id } = asked;
      return tell(client, asked, (session) => callKit(client, session, "close", { id }, tellMs));
    }
    case "pass": {
      const session = await heldSession(client, asked);
      return { ok: true, value: await client.terminalPass(session) };
    }
    case "base":
      return { ok: true, value: await baseOf(client) };
    case "add": {
      checkPlan(asked.size, asked.quiet);
      const copy = await addCopy(client, asked, isFree(planNow()), satelliteKit);
      return { ok: true, value: shown(copy) };
    }
    case "add-deck": {
      const copy = await addDeck(client, isFree(planNow()), satelliteKit);
      return { ok: true, value: shown(copy) };
    }
    case "stop":
    case "wake":
    case "restart":
    case "resize":
    case "retry":
    case "remove":
    case "tune":
    case "setup":
    case "variables":
      return act(client, asked);
  }
}

function refusalOf(error: unknown): WebRefusal {
  if (error instanceof WebRefusal) return error;
  if (error instanceof LeftAwake) {
    const { status, code, message, waitMs } = refusalOf(error.cause);
    return new WebRefusal(status, code, `${message} ${error.message}`, waitMs);
  }
  if (error instanceof ActRefusal) {
    const [status, code] = troubles[error.trouble];
    return new WebRefusal(status, code, error.message);
  }
  if (error instanceof CopyRefusal) return new WebRefusal(422, "copy-refused", error.message);
  if (error instanceof CloudTrouble) return new WebRefusal(502, "failed", error.message);
  if (error instanceof CloudRefusal) {
    if (error.status === 404) return new WebRefusal(404, "not-found", gone);
    if (error.status === 410) return new WebRefusal(409, "asleep", "That copy went to sleep.");
    if (error.status === 429) {
      const message = "Vercel asks for a pause. Try again in a minute.";
      return new WebRefusal(429, "limit", message, error.waitMs);
    }
    return new WebRefusal(502, "failed", "Vercel refused that. Try again.");
  }
  if (error instanceof Error && lateNames.has(error.name)) {
    return new WebRefusal(504, "failed", "Vercel didn't answer in time.");
  }
  return new WebRefusal(502, "failed", "Satellite couldn't finish that with Vercel. Try again.");
}

function answerOf(answer: WebAnswer<unknown>, status = 200): Response {
  return Response.json(answer, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      [webVersionHeader]: satelliteVersion,
    },
  });
}

async function callOf(request: Request): Promise<WebCall> {
  const { data: asked } = webCall.safeParse(await guardedBody(request));
  if (asked === undefined) throw wrongShape();
  if (
    asked.call === "ask" &&
    !bridgeRequests[asked.channel].request.safeParse(asked.request).success
  ) {
    throw wrongShape();
  }
  return asked;
}

const readsOnly = new Set<WebCall["call"]>(["list", "report", "ask", "base"]);

function isRead(asked: WebCall): boolean {
  if (asked.call === "ask") return asked.channel !== "processes.stop";
  return readsOnly.has(asked.call);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const asked = await callOf(request);
    await behindLogin(request, !isRead(asked));
    const pass = projectPass(request.headers.get("x-vercel-oidc-token"));
    const client = clientOf(pass);
    return answerOf(await resultOf(client, asked));
  } catch (error) {
    const { status, code, message, waitMs } = refusalOf(error);
    if (status >= 500) {
      const first = error instanceof LeftAwake ? error.cause : error;
      const theirs = first instanceof CloudRefusal ? ` ${String(first.status)}` : "";
      console.error(`Satellite refused a request with ${String(status)}${theirs}`);
    }
    const answer = answerOf({ ok: false, error: { code, message } }, status);
    if (waitMs !== null) answer.headers.set("retry-after", String(Math.ceil(waitMs / 1000)));
    return answer;
  }
}
