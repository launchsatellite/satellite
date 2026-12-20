import { useEffect, useState } from "react";
import type { CloudView } from "../../shared/bridge-contract.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";

export function useCloud(): CloudView | null | undefined {
  const [view, setView] = useState<CloudView | null>();
  useEffect(() => {
    const stop = subscribe("cloud.changed", setView);
    void invoke("cloud.state", {}).then((answer) => {
      setView((current) => current ?? (answer.ok ? answer.value : null));
    });
    return stop;
  }, []);
  return view;
}
