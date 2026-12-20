import type { z } from "zod";
import type { AskedChannel } from "../cloud/kit-calls.ts";
import {
  bridgeRequests,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeResult,
} from "../shared/bridge-contract.ts";
import { problemResult, type CopyFollower } from "./copy-follower.ts";
import type { WebApi } from "./web-api-client.ts";

const answers: { [C in AskedChannel]: { response: z.ZodType<BridgeResponse<C>> } } = bridgeRequests;

export function createCopyAsks(copies: Pick<CopyFollower, "running">, api: Pick<WebApi, "ask">) {
  const ask = async <C extends AskedChannel>(
    place: string,
    channel: C,
    request: BridgeRequest<C>,
  ): Promise<BridgeResult<BridgeResponse<C>>> => {
    const copy = copies.running(place);
    if (copy === null) {
      return { ok: false, error: { code: "refused", message: "That copy isn't on." } };
    }
    const asked = { call: "ask", copy: copy.id, channel, request } as const;
    const reply = await api.ask(asked, answers[channel].response);
    return reply.ok ? reply : problemResult(reply.problem);
  };

  return {
    processes: ({ copy }: BridgeRequest<"cloud.processes">) => ask(copy, "processes.list", {}),
    stopProcess: ({ copy, pid, started }: BridgeRequest<"cloud.stop-process">) =>
      ask(copy, "processes.stop", { pid, started }),
  };
}
