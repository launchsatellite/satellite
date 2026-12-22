import { useState } from "react";
import type { CloudView } from "../../shared/bridge-contract.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Row, type Ask } from "./cloud-card.tsx";
import { isPro } from "./cloud-words.ts";
import { CopyRows, type AskedAct } from "./copy-rows.tsx";

export function CloudCopies({ view, busy, ask }: { view: CloudView; busy: boolean; ask: Ask }) {
  const [asked, setAsked] = useState<AskedAct | null>(null);
  const { read, problem, list } = view.copies;
  return (
    <>
      {problem !== null && (
        <Row pixel="needs-you" name="Satellite couldn't read your copies" detail={problem} />
      )}
      {list.length === 0 && problem === null && (
        <Row
          name={
            read
              ? "No cloud copies yet. Add one from the Deck's or a project's menu."
              : view.account.state === "connected"
                ? "Reading your cloud copies"
                : "Your cloud copies show here once Vercel is connected."
          }
        />
      )}
      <CopyRows
        copies={list}
        pro={isPro(view)}
        isBusy={() => busy}
        asked={asked}
        computer="this computer"
        returnFocusTo="cloud-copies"
        onAsk={setAsked}
        onAct={({ id, unpushed, madeAt, since }, act, size) => {
          if (madeAt === null) return;
          ask(() => invoke("cloud.act", { copy: id, act, unpushed, size, madeAt, since }));
        }}
        onKeep={({ id, madeAt, since }) => {
          if (madeAt === null) return;
          ask(() => invoke("cloud.tune", { copy: id, keep: true, run: { madeAt, since } }));
        }}
      />
    </>
  );
}
