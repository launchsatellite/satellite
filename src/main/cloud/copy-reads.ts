import type { AskedChannel } from "../../cloud/kit-calls.ts";
import { bridgeRequests, type BridgeResponse } from "../../shared/bridge-contract.ts";
import { pageSignal } from "../bridge/page-signal.ts";
import type { BridgeHandler, BridgeHandlers } from "../bridge/registry.ts";

type ReadChannel = Exclude<AskedChannel, "processes.list" | "processes.stop">;
export interface CopyReads {
  isCopy(projectId: string): boolean;
  inside(projectId: string): string;
  ask(copy: string, channel: ReadChannel, request: unknown, page: AbortSignal): Promise<unknown>;
}

const answers: { [C in ReadChannel]: (value: unknown) => BridgeResponse<C> } = {
  "changes.list": (value) => bridgeRequests["changes.list"].response.parse(value),
  "changes.file": (value) => bridgeRequests["changes.file"].response.parse(value),
  "files.list": (value) => bridgeRequests["files.list"].response.parse(value),
  "files.read": (value) => bridgeRequests["files.read"].response.parse(value),
  "files.find": (value) => bridgeRequests["files.find"].response.parse(value),
  "pullRequest.read": (value) => bridgeRequests["pullRequest.read"].response.parse(value),
  "pullRequest.log": (value) => bridgeRequests["pullRequest.log"].response.parse(value),
};

function readWhereItLives<C extends ReadChannel>(
  channel: C,
  cloud: CopyReads,
  here: BridgeHandler<C>,
): BridgeHandler<C> {
  return async (request, owner) => {
    const { projectId } = request.workspace;
    if (!cloud.isCopy(projectId)) return here(request, owner);
    const workspace = { ...request.workspace, projectId: cloud.inside(projectId) };
    const asked = { ...request, workspace };
    return answers[channel](await cloud.ask(projectId, channel, asked, pageSignal(owner)));
  };
}

export function withCopyReads(
  cloud: CopyReads,
  here: Pick<BridgeHandlers, ReadChannel>,
): Pick<BridgeHandlers, ReadChannel> {
  return {
    "changes.list": readWhereItLives("changes.list", cloud, here["changes.list"]),
    "changes.file": readWhereItLives("changes.file", cloud, here["changes.file"]),
    "files.list": readWhereItLives("files.list", cloud, here["files.list"]),
    "files.read": readWhereItLives("files.read", cloud, here["files.read"]),
    "files.find": readWhereItLives("files.find", cloud, here["files.find"]),
    "pullRequest.read": readWhereItLives("pullRequest.read", cloud, here["pullRequest.read"]),
    "pullRequest.log": readWhereItLives("pullRequest.log", cloud, here["pullRequest.log"]),
  };
}
