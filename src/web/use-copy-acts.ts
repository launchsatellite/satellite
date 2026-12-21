import { useState } from "react";
import type { CloudAct, CloudCopyView, CloudSize } from "../shared/bridge-contract.ts";
import { invoke } from "../renderer/bridge/bridge-client.ts";
import type { AskedAct } from "../renderer/cloud/copy-rows.tsx";
import type { Notify } from "../renderer/ui/toast.tsx";
import type { CopyFollower } from "./copy-follower.ts";

export interface CopyActs {
  readonly asked: AskedAct | null;
  readonly askedFrom: string;
  readonly ask: (asked: AskedAct | null, returnFocusTo?: string) => void;
  readonly keep: (id: string) => void;
  readonly run: (copy: CloudCopyView, act: CloudAct, size: CloudSize | null) => void;
}

export function useCopyActs(follower: CopyFollower, notify: Notify): CopyActs {
  const [asked, setAsked] = useState<AskedAct | null>(null);
  const [askedFrom, setAskedFrom] = useState("cloud-header");
  const ask = (next: AskedAct | null, returnFocusTo = "cloud-header") => {
    setAsked(next);
    setAskedFrom(returnFocusTo);
  };
  const run = async (
    { id, unpushed, madeAt }: CloudCopyView,
    act: CloudAct,
    size: CloudSize | null,
  ) => {
    if (madeAt === null) return;
    const answer = await invoke("cloud.act", { copy: id, act, unpushed, size, madeAt });
    if (answer.ok) return;
    notify(answer.error.message, "error");
    const now = follower.read().copies?.find((copy) => copy.id === id);
    if (act === "remove" && now !== undefined && now.unpushed !== unpushed) {
      setAsked((other) => other ?? { id, act, madeAt });
    }
  };
  const keep = async (id: string) => {
    const answer = await invoke("cloud.tune", { copy: id, keep: true });
    if (!answer.ok) notify(answer.error.message, "error");
  };
  return {
    asked,
    askedFrom,
    ask,
    keep: (id) => void keep(id),
    run: (copy, act, size) => void run(copy, act, size),
  };
}
