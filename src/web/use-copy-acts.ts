import { useState } from "react";
import type { CloudAct, CloudCopyView, CloudSize } from "../shared/bridge-contract.ts";
import { invoke } from "../renderer/bridge/bridge-client.ts";
import type { AskedAct } from "../renderer/cloud/copy-rows.tsx";
import type { Notify } from "../renderer/ui/toast.tsx";
import type { CopyFollower } from "./copy-follower.ts";

export interface CopyActs {
  readonly asked: AskedAct | null;
  readonly ask: (asked: AskedAct | null) => void;
  readonly run: (copy: CloudCopyView, act: CloudAct, size: CloudSize | null) => void;
}

export function useCopyActs(follower: CopyFollower, notify: Notify): CopyActs {
  const [asked, ask] = useState<AskedAct | null>(null);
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
      ask((other) => other ?? { id, act, madeAt });
    }
  };
  return { asked, ask, run: (copy, act, size) => void run(copy, act, size) };
}
