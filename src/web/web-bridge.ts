import type { z } from "zod";
import {
  bridgeRequests,
  linkRefusal,
  type BridgeChannel,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeResult,
} from "../shared/bridge-contract.ts";
import { checkedLink } from "../shared/checked-link.ts";
import type { SatelliteApi } from "../shared/satellite-api.ts";
import { createCopyAsks } from "./copy-asks.ts";
import type { CopyFollower } from "./copy-follower.ts";
import type { WebApi } from "./web-api-client.ts";
import { createWebTerminals, type Emit, type WebSocketLike } from "./web-terminals.ts";

type Handler = (payload: unknown) => Promise<unknown>;

const requestSchemas: { [C in BridgeChannel]: { request: z.ZodType<BridgeRequest<C>> } } =
  bridgeRequests;
const done = { ok: true, value: {} } as const;
const linkGapMs = 1000;

function refused(message: string): BridgeResult<never> {
  return { ok: false, error: { code: "refused", message } };
}

function handled<C extends BridgeChannel>(
  channel: C,
  run: (
    request: BridgeRequest<C>,
  ) => Promise<BridgeResult<BridgeResponse<C>>> | BridgeResult<BridgeResponse<C>>,
): [string, Handler] {
  return [
    channel,
    async (payload) => {
      const { data } = requestSchemas[channel].request.safeParse(payload);
      return data === undefined ? refused("Satellite refused a request it can't read.") : run(data);
    },
  ];
}

function linkOpener(openTab: (address: string) => void) {
  let lastOpen = Number.NEGATIVE_INFINITY;
  return ({ url }: BridgeRequest<"links.open">) => {
    const link = checkedLink(url);
    if (link === null) return refused(linkRefusal);
    const now = performance.now();
    if (now - lastOpen < linkGapMs) {
      return refused("Satellite opens one link at a time. Try again in a moment.");
    }
    lastOpen = now;
    openTab(link.href);
    return done;
  };
}

export function createWebBridge(
  follower: CopyFollower,
  api: WebApi,
  openSocket: (address: string) => WebSocketLike,
  openTab: (address: string) => void,
  isDriven: boolean,
) {
  const listeners = new Set<(event: string, payload: unknown) => void>();
  const emit: Emit = (event, payload) => {
    for (const listener of listeners) listener(event, payload);
  };
  const terminals = createWebTerminals(follower, api, openSocket, emit, isDriven);
  const asks = createCopyAsks(follower, api);
  follower.subscribe(terminals.look);
  const handlers = new Map<string, Handler>([
    handled("cloud.act", follower.act),
    handled("cloud.tune", follower.tune),
    handled("cloud.setup", follower.setUp),
    handled("cloud.variables", follower.keepVariables),
    handled("cloud.end", ({ copy, session }) => follower.end(copy, session)),
    handled("cloud.processes", asks.processes),
    handled("cloud.stop-process", asks.stopProcess),
    handled("cloud.add", (asked) => follower.add({ call: "add", ...asked })),
    handled("cloud.add-deck", () => follower.add({ call: "add-deck" })),
    handled("changes.list", asks.reads("changes.list")),
    handled("changes.file", asks.reads("changes.file")),
    handled("files.list", asks.reads("files.list")),
    handled("files.read", asks.reads("files.read")),
    handled("files.find", asks.reads("files.find")),
    handled("pullRequest.read", asks.reads("pullRequest.read")),
    handled("pullRequest.log", asks.reads("pullRequest.log")),
    handled("links.open", linkOpener(openTab)),
    handled("sessions.resumable", () => ({
      ok: true,
      value: { resumable: false, unconfirmed: null },
    })),
    handled("terminal.start", terminals.start),
    handled("terminal.write", (request) => {
      terminals.write(request);
      return done;
    }),
    handled("terminal.resize", (request) => {
      terminals.resize(request);
      return done;
    }),
    handled("terminal.ack", (request) => {
      terminals.ack(request);
      return done;
    }),
    handled("terminal.close", (request) => {
      terminals.close(request);
      return done;
    }),
  ]);
  const bridge: SatelliteApi = {
    invoke: (channel, payload) =>
      handlers.get(channel)?.(payload) ?? Promise.resolve(refused("The web app can't do that.")),
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    pathForFile: () => "",
  };
  return { bridge, seen: terminals.seen };
}
