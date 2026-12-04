import { useEffect, useState } from "react";
import type { UpdateState } from "../../shared/bridge-contract.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";

export function useUpdates(): UpdateState {
  const [state, setState] = useState<UpdateState>({ phase: "unavailable" });
  useEffect(() => {
    const stop = subscribe("updates.changed", setState);
    void invoke("updates.state", {}).then((answer) => {
      if (answer.ok) setState(answer.value);
    });
    return stop;
  }, []);
  return state;
}

export function readyVersion(state: UpdateState): string | null {
  return state.phase === "ready" ? state.version : null;
}

export function releaseAddress(version: string): string {
  return `https://github.com/launchsatellite/satellite/releases/tag/v${version}`;
}
