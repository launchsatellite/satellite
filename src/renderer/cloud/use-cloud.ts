import { useEffect, useState } from "react";
import type { CloudView } from "../../shared/bridge-contract.ts";
import { invoke, subscribe } from "../bridge/bridge-client.ts";

export function useCloud(): CloudView | null {
  const [view, setView] = useState<CloudView | null>(null);
  useEffect(() => {
    const stop = subscribe("cloud.changed", setView);
    void invoke("cloud.state", {}).then((answer) => {
      if (answer.ok) setView((current) => current ?? answer.value);
    });
    return stop;
  }, []);
  return view;
}
