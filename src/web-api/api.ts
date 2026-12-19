import { bridgeRequests } from "../shared/bridge-contract.ts";
import {
  CloudRefusal,
  CloudTrouble,
  createCloudClient,
  type CloudClient,
  type CommandResult,
} from "../cloud/cloud-client.ts";
import type { CloudCopy } from "../cloud/cloud-copy.ts";
import {
  ActRefusal,
  removeCopy,
  stopCopy,
  wakeCopy,
  type ActTrouble,
  type SeenCopy,
} from "../cloud/copy-acts.ts";
import { askCopy } from "../cloud/copy-ask.ts";
import { readReport } from "../cloud/copy-renewal.ts";
import { callKit } from "../cloud/kit-upload.ts";
import {
  webCall,
  type WebAnswer,
  type WebCall,
  type WebCode,
  type WebCopy,
} from "../cloud/web-calls.ts";
import { guardedBody, WebRefusal } from "./guard.ts";
import { fetchSender, projectPass } from "./vercel-fetch.ts";

const tellMs = 30_000;
const done = { ok: true, value: null } as const;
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

function shown(copy: CloudCopy): WebCopy {
  const { kind, id, repository, agent, quiet, keep, unpushed, state, session } = copy;
  const { size, region, network, changedAt, limitMs, deletedAt } = copy;
  return {
    ...{ kind, id, repository, agent, quiet, keep, unpushed, state, session },
    ...{ size, region, network, changedAt, limitMs, deletedAt },
  };
}

async function copiesOf(client: CloudClient): Promise<CloudCopy[]> {
  return (await client.list()).filter(({ kind }) => kind !== "base");
}

async function sessionOn(client: CloudClient, id: string): Promise<string> {
  const copy = (await copiesOf(client)).find((one) => one.id === id);
  if (copy === undefined) throw new ActRefusal("gone");
  if (copy.state !== "on") throw new WebRefusal(409, "asleep", "That copy isn't on.");
  return copy.session;
}

function seenIn({ copy, state, session }: { copy: string } & Omit<SeenCopy, "id">): SeenCopy {
  return { id: copy, state, session };
}

async function tell(
  client: CloudClient,
  copy: string,
  send: (session: string) => Promise<CommandResult>,
): Promise<WebAnswer<null>> {
  const { exitCode } = await send(await sessionOn(client, copy));
  if (exitCode !== 0) throw new CloudTrouble("That copy couldn't do that.");
  return done;
}

async function resultOf(client: CloudClient, asked: WebCall): Promise<WebAnswer<unknown>> {
  switch (asked.call) {
    case "list":
      return { ok: true, value: (await copiesOf(client)).map(shown) };
    case "report": {
      const session = await sessionOn(client, asked.copy);
      return { ok: true, value: await readReport(client, session, asked.since) };
    }
    case "ask":
      return askCopy(client, await sessionOn(client, asked.copy), asked.channel, asked.request);
    case "key": {
      const { id, name } = asked;
      return tell(client, asked.copy, (session) =>
        callKit(client, session, "key", { id, name }, tellMs),
      );
    }
    case "close": {
      const { id } = asked;
      return tell(client, asked.copy, (session) =>
        callKit(client, session, "close", { id }, tellMs),
      );
    }
    case "pass": {
      const session = await sessionOn(client, asked.copy);
      return { ok: true, value: await client.terminalPass(session) };
    }
    case "stop":
      await stopCopy(client, seenIn(asked));
      return done;
    case "wake":
      await wakeCopy(client, seenIn(asked));
      return done;
    case "remove":
      await removeCopy(client, seenIn(asked), asked.unpushed);
      return done;
  }
}

function refusalOf(error: unknown): WebRefusal {
  if (error instanceof WebRefusal) return error;
  if (error instanceof ActRefusal) {
    const [status, code] = troubles[error.trouble];
    return new WebRefusal(status, code, error.message);
  }
  if (error instanceof CloudTrouble) return new WebRefusal(502, "failed", error.message);
  if (error instanceof CloudRefusal) {
    if (error.status === 404) return new WebRefusal(404, "not-found", "That copy is gone.");
    if (error.status === 410) return new WebRefusal(409, "asleep", "That copy went to sleep.");
    if (error.status === 429) {
      return new WebRefusal(429, "limit", "Vercel asks for a pause. Try again in a minute.");
    }
    return new WebRefusal(502, "failed", "Vercel refused that. Try again.");
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    return new WebRefusal(504, "failed", "Vercel didn't answer in time.");
  }
  return new WebRefusal(502, "failed", "Satellite couldn't finish that with Vercel. Try again.");
}

function answerOf(answer: WebAnswer<unknown>, status = 200): Response {
  return Response.json(answer, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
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

export async function POST(request: Request): Promise<Response> {
  try {
    const asked = await callOf(request);
    const pass = projectPass(request.headers.get("x-vercel-oidc-token"));
    const client = createCloudClient(fetchSender(pass), pass.project);
    return answerOf(await resultOf(client, asked));
  } catch (error) {
    const { status, code, message } = refusalOf(error);
    if (status >= 500) {
      const theirs = error instanceof CloudRefusal ? ` ${String(error.status)}` : "";
      console.error(`Satellite refused a request with ${String(status)}${theirs}`);
    }
    return answerOf({ ok: false, error: { code, message } }, status);
  }
}
