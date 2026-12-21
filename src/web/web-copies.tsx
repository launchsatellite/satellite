import { CloudCard, Row } from "../renderer/cloud/cloud-card.tsx";
import { stateNames } from "../renderer/cloud/cloud-words.ts";
import { CopyRows } from "../renderer/cloud/copy-rows.tsx";
import type { Followed } from "./copy-follower.ts";
import type { CopyActs } from "./use-copy-acts.ts";

export function WebCopies({
  followed: { copies, unnamed, busy, pro },
  acts,
  onOpen,
}: {
  followed: Followed;
  acts: CopyActs;
  onOpen: (id: string) => void;
}) {
  return (
    <section className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[680px] px-4 py-6">
        <CloudCard name="Cloud copies" testId="web-copies">
          <CopyRows
            copies={copies ?? []}
            pro={pro}
            isBusy={(id) => busy.has(id)}
            asked={acts.asked}
            computer="your computer"
            returnFocusTo={acts.askedFrom}
            onAsk={(asked) => {
              acts.ask(asked, "web-copies");
            }}
            onAct={acts.run}
            onKeep={acts.keep}
            onOpen={onOpen}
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
