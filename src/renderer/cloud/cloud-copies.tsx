import { useState } from "react";
import type {
  CloudAct,
  CloudCopyView,
  CloudSize,
  CloudView,
} from "../../shared/bridge-contract.ts";
import { deckName } from "../../shared/deck.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { useSharedNow } from "../ui/shared-now.ts";
import type { PixelState } from "../ui/status-pixel.tsx";
import { CloudActDialog } from "./cloud-act-dialog.tsx";
import { Row, type Ask } from "./cloud-card.tsx";
import { copyActs, deletionSentence, isDeleted, isPro, stateNames } from "./cloud-words.ts";

interface Asked {
  id: string;
  act: CloudAct;
  madeAt: number | null;
}

function pixelOf({ state, working }: CloudCopyView): PixelState {
  if (state === "failed") return "needs-you";
  return working ? "working" : "idle";
}

export function CloudCopies({ view, busy, ask }: { view: CloudView; busy: boolean; ask: Ask }) {
  const now = useSharedNow();
  const [asked, setAsked] = useState<Asked | null>(null);
  const { read, problem, list } = view.copies;
  const askedCopy = list.find(({ id, madeAt }) => id === asked?.id && madeAt === asked.madeAt);
  const run = (copy: CloudCopyView, act: CloudAct, size: CloudSize | null = null) => {
    setAsked(null);
    const { id, unpushed, madeAt } = copy;
    if (madeAt !== null) ask(() => invoke("cloud.act", { copy: id, act, unpushed, size, madeAt }));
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
              ? "No cloud copies yet. Add one from the Deck's or a project's menu"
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
          name={copy.repository === null ? deckName : visibleText(copy.repository)}
          detail={
            copy.problem === null
              ? (deletionSentence(copy, now) ??
                `${stateNames[copy.state]}. ${String(copy.size)} vCPU, sleeps when quiet for ${copy.quiet}.`)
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
                if (asks) setAsked({ id: copy.id, act, madeAt: copy.madeAt });
                else run(copy, act);
              }}
            >
              {name}
            </Button>
          ))}
          {deletionSentence(copy, now) !== null && !isDeleted(copy) && (
            <Button
              variant="secondary"
              size="small"
              disabled={busy}
              testId="cloud-keep"
              onClick={() => {
                ask(() => invoke("cloud.tune", { copy: copy.id, keep: true }));
              }}
            >
              Keep
            </Button>
          )}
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
          pro={isPro(view)}
          onConfirm={(size) => {
            run(askedCopy, asked.act, size);
          }}
        />
      )}
    </>
  );
}
