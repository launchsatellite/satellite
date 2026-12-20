import { useState } from "react";
import type { CloudAct, CloudCopyView, CloudView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import type { PixelState } from "../ui/status-pixel.tsx";
import { CloudActDialog } from "./cloud-act-dialog.tsx";
import { Row, type Ask } from "./cloud-card.tsx";
import { copyActs } from "./cloud-words.ts";

interface Asked {
  id: string;
  act: CloudAct;
}

const stateNames: Record<CloudCopyView["state"], string> = {
  making: "Being made",
  on: "On",
  waking: "Waking",
  stopping: "Stopping",
  asleep: "Asleep",
  failed: "Couldn't start",
  removing: "Removing",
};

function pixelOf({ state, working }: CloudCopyView): PixelState {
  if (state === "failed") return "needs-you";
  return working ? "working" : "idle";
}

export function CloudCopies({ view, busy, ask }: { view: CloudView; busy: boolean; ask: Ask }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const { read, problem, list } = view.copies;
  const askedCopy = list.find(({ id }) => id === asked?.id);
  const run = ({ id, unpushed }: CloudCopyView, act: CloudAct) => {
    setAsked(null);
    ask(() => invoke("cloud.act", { copy: id, act, unpushed }));
  };
  return (
    <>
      {problem !== null && (
        <Row pixel="needs-you" name="Satellite couldn't read your copies" detail={problem} />
      )}
      {list.length === 0 && problem === null && (
        <Row
          name={
            read
              ? "No cloud copies yet. Add one from a project's menu"
              : view.account.state === "connected"
                ? "Reading your cloud copies"
                : "Your cloud copies show here once Vercel is connected"
          }
        />
      )}
      {list.map((copy) => (
        <Row
          key={copy.id}
          testId="cloud-copy"
          pixel={pixelOf(copy)}
          name={visibleText(copy.repository)}
          detail={
            copy.problem === null
              ? `${stateNames[copy.state]}. ${String(copy.size)} vCPU, sleeps when quiet for ${copy.quiet}.`
              : `${stateNames[copy.state]}. ${visibleText(copy.problem)}`
          }
        >
          {copyActs(copy).map(({ act, name, asks }) => (
            <Button
              key={act}
              variant="secondary"
              size="small"
              disabled={busy}
              testId={`cloud-${act}`}
              onClick={() => {
                if (asks) setAsked({ id: copy.id, act });
                else run(copy, act);
              }}
            >
              {name}
            </Button>
          ))}
        </Row>
      ))}
      {asked !== null && askedCopy !== undefined && (
        <CloudActDialog
          returnFocusTo="cloud-copies"
          copy={askedCopy}
          act={asked.act}
          onClose={() => {
            setAsked(null);
          }}
          onConfirm={() => {
            run(askedCopy, asked.act);
          }}
        />
      )}
    </>
  );
}
