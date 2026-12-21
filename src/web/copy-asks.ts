import type { z } from "zod";
import type { AskedChannel } from "../cloud/kit-calls.ts";
import { BridgeFailure } from "../shared/bridge-failure.ts";
import { createReadQueue } from "../shared/read-queue.ts";
import {
  bridgeRequests,
  type BridgeErrorCode,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeResult,
} from "../shared/bridge-contract.ts";
import { problemResult, type CopyFollower } from "./copy-follower.ts";
import type { WebApi } from "./web-api-client.ts";

type ReadChannel = Exclude<AskedChannel, "processes.list" | "processes.stop">;
interface CopyReads {
  readonly inSlot: ReturnType<typeof createReadQueue>;
  readonly findSlot: ReturnType<typeof createReadQueue>;
  finding: AbortController;
}

const readsAtOnce = 4;
const readsWaiting = 16;
const queueFull = "Satellite is reading a lot in that copy at once. It tries again in a moment.";
const answers: { [C in AskedChannel]: { response: z.ZodType<BridgeResponse<C>> } } = bridgeRequests;

function refused(code: BridgeErrorCode, message: string): BridgeResult<never> {
  return { ok: false, error: { code, message } };
}

export function createCopyAsks(
  copies: Pick<CopyFollower, "running" | "read" | "whileShown" | "heard" | "lookAgain">,
  api: Pick<WebApi, "ask">,
) {
  const queues = new Map<string, CopyReads>();

  const readsOf = (place: string): CopyReads => {
    const made = queues.get(place) ?? {
      inSlot: createReadQueue(readsAtOnce, readsWaiting, queueFull),
      findSlot: createReadQueue(1, 1, queueFull),
      finding: new AbortController(),
    };
    queues.set(place, made);
    return made;
  };

  const ask = async <C extends AskedChannel>(
    place: string,
    channel: C,
    request: BridgeRequest<C>,
    isRead = true,
  ): Promise<BridgeResult<BridgeResponse<C>>> => {
    const copy = copies.running(place);
    const isActing = isRead && copies.read().busy.has(place);
    if (copy === null || copy.isBusy || isActing) return refused("refused", "That copy isn't on.");
    const { problem } = copies.read();
    if (problem !== null) return problemResult(problem);
    const asked = { call: "ask", copy: copy.id, session: copy.session, channel, request } as const;
    const reply = await api.ask(asked, answers[channel].response);
    copies.heard(reply);
    if (reply.ok) return reply;
    if (reply.problem.kind === "refused" && reply.problem.code === "changed") copies.lookAgain();
    return problemResult(reply.problem);
  };

  const read = async <C extends AskedChannel>(
    place: string,
    channel: C,
    request: BridgeRequest<C>,
  ): Promise<BridgeResult<BridgeResponse<C>>> => {
    const reads = readsOf(place);
    const ends = [copies.whileShown()];
    if (channel === "files.find") {
      reads.finding.abort();
      reads.finding = new AbortController();
      ends.push(reads.finding.signal);
    }
    const stop = AbortSignal.any(ends);
    const stopped = refused("refused", "That read was stopped.");
    const work = async () => {
      const result = await ask(place, channel, request);
      return stop.aborted ? stopped : result;
    };
    try {
      return await (channel === "files.find"
        ? reads.findSlot(stop, () => reads.inSlot(stop, work))
        : reads.inSlot(stop, work));
    } catch (error) {
      if (stop.aborted) return stopped;
      if (error instanceof BridgeFailure) return refused(error.code, error.message);
      throw error;
    }
  };

  return {
    processes: ({ copy }: BridgeRequest<"cloud.processes">) => read(copy, "processes.list", {}),
    stopProcess: ({ copy, pid, started }: BridgeRequest<"cloud.stop-process">) =>
      ask(copy, "processes.stop", { pid, started }, false),
    reads:
      <C extends ReadChannel>(channel: C) =>
      (request: BridgeRequest<C>) =>
        read(request.workspace.projectId, channel, request),
  };
}
