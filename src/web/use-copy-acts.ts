import { useState } from "react";
import { unpushedMoved } from "../cloud/act-rules.ts";
import type { CloudAct, CloudCopyView, CloudSize } from "../shared/bridge-contract.ts";
import { invoke } from "../renderer/bridge/bridge-client.ts";
import type { AskedAct } from "../renderer/cloud/copy-rows.tsx";
import type { Notify } from "../renderer/ui/toast.tsx";
import type { CopyFollower } from "./copy-follower.ts";

export interface CopyActs {
  readonly asked: AskedAct | null;
  readonly askedFrom: string;
  readonly ask: (asked: AskedAct | null, returnFocusTo?: string) => void;
  readonly keep: (copy: CloudCopyView) => void;
  readonly run: (copy: CloudCopyView, act: CloudAct, size: CloudSize | null) => void;
}

export function useCopyActs(follower: CopyFollower, notify: Notify): CopyActs {
  const [asked, setAsked] = useState<AskedAct | null>(null);
  const [askedFrom, setAskedFrom] = useState("cloud-header");
  const ask = (next: AskedAct | null, returnFocusTo = "cloud-header") => {
    setAsked(next);
    setAskedFrom(returnFocusTo);
  };
  const [refused, setRefused] = useState<readonly CloudCopyView[]>([]);
  const { copies } = follower.read();
  const nowOf = (one: CloudCopyView) => copies?.find(({ id }) => id === one.id);
  const waiting = refused.filter((one) => nowOf(one)?.madeAt === one.madeAt);
  const ready = waiting.find((one) => nowOf(one)?.unpushed !== one.unpushed);
  const again = asked === null && ready !== undefined ? nowOf(ready) : undefined;
  if (again !== undefined) {
    setRefused(waiting.filter((one) => one !== ready));
    const { id, madeAt, since } = again;
    ask({ id, act: "remove", madeAt, since });
  } else if (waiting.length !== refused.length) setRefused(waiting);
  const run = async (copy: CloudCopyView, act: CloudAct, size: CloudSize | null) => {
    const { id, unpushed, madeAt, since } = copy;
    if (madeAt === null) return;
    setRefused((all) => all.filter((one) => one.id !== id));
    const answer = await invoke("cloud.act", { copy: id, act, unpushed, size, madeAt, since });
    if (answer.ok) return;
    notify(answer.error.message, "error");
    if (answer.error.message === unpushedMoved) setRefused((all) => [...all, copy]);
  };
  const keep = async ({ id, madeAt, since }: CloudCopyView) => {
    if (madeAt === null) return;
    const answer = await invoke("cloud.tune", { copy: id, keep: true, run: { madeAt, since } });
    if (!answer.ok) notify(answer.error.message, "error");
  };
  return {
    asked,
    askedFrom,
    ask,
    keep: (copy) => void keep(copy),
    run: (copy, act, size) => void run(copy, act, size),
  };
}
