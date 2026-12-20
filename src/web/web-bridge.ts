import { bridgeRequests, type BridgeResult } from "../shared/bridge-contract.ts";
import type { SatelliteApi } from "../shared/satellite-api.ts";
import type { CopyFollower } from "./copy-follower.ts";

function refused(message: string): BridgeResult<never> {
  return { ok: false, error: { code: "refused", message } };
}

export function createWebBridge({ act }: Pick<CopyFollower, "act">): SatelliteApi {
  return {
    invoke: async (channel, payload) => {
      if (channel !== "cloud.act") return refused("The web app can't do that.");
      const { data } = bridgeRequests["cloud.act"].request.safeParse(payload);
      return data === undefined
        ? refused("Satellite refused a request with the wrong shape.")
        : act(data);
    },
    onEvent: () => () => undefined,
    pathForFile: () => "",
  };
}
