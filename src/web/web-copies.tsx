import { useState } from "react";
import { unpushedMoved } from "../cloud/act-rules.ts";
import type { CloudAct, CloudCopyView, CloudSize } from "../shared/bridge-contract.ts";
import { invoke } from "../renderer/bridge/bridge-client.ts";
import { CloudCard, Row } from "../renderer/cloud/cloud-card.tsx";
import { stateNames } from "../renderer/cloud/cloud-words.ts";
import { CopyRows, type AskedAct } from "../renderer/cloud/copy-rows.tsx";
import type { Followed } from "./copy-follower.ts";

export function WebCopies({
  followed: { copies, unnamed, busy, pro },
  onProblem,
}: {
  followed: Followed;
  onProblem: (message: string) => void;
}) {
  const [asked, setAsked] = useState<AskedAct | null>(null);
  const [refused, setRefused] = useState<readonly CloudCopyView[]>([]);
  const nowOf = (one: CloudCopyView) => copies?.find(({ id }) => id === one.id);
  const waiting = refused.filter((one) => nowOf(one)?.madeAt === one.madeAt);
  const ready = waiting.find((one) => nowOf(one)?.unpushed !== one.unpushed);
  const again = asked === null && ready !== undefined ? nowOf(ready) : undefined;
  if (again !== undefined) {
    setRefused(waiting.filter((one) => one !== ready));
    const { id, madeAt, since } = again;
    setAsked({ id, act: "remove", madeAt, since });
  } else if (waiting.length !== refused.length) setRefused(waiting);
  const run = async (copy: CloudCopyView, act: CloudAct, size: CloudSize | null) => {
    const { id, unpushed, madeAt, since } = copy;
    if (madeAt === null) return;
    setRefused((all) => all.filter((one) => one.id !== id));
    const answer = await invoke("cloud.act", { copy: id, act, unpushed, size, madeAt, since });
    if (answer.ok) return;
    onProblem(answer.error.message);
    if (answer.error.message === unpushedMoved) setRefused((all) => [...all, copy]);
  };
  return (
    <section className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[640px] px-4 py-6">
        <CloudCard name="Cloud copies" testId="web-copies">
          <CopyRows
            copies={copies ?? []}
            pro={pro}
            isBusy={(id) => busy.has(id)}
            asked={asked}
            computer="your computer"
            returnFocusTo="web-copies"
            onAsk={setAsked}
            onAct={(copy, act, size) => void run(copy, act, size)}
          />
          {unnamed.map(({ id, state, size, quiet }) => (
            <Row
              key={id}
              testId="web-unnamed"
              pixel={state === "failed" ? "needs-you" : "idle"}
              name="A copy Satellite can't name"
              detail={`${stateNames[state]}. ${String(size)} vCPU, sleeps when quiet for ${quiet}.`}
            />
          ))}
        </CloudCard>
      </div>
    </section>
  );
}
