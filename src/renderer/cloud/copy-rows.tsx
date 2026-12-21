import type { CloudAct, CloudCopyView, CloudSize } from "../../shared/bridge-contract.ts";
import { deckName } from "../../shared/deck.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { useSharedNow } from "../ui/shared-now.ts";
import type { PixelState } from "../ui/status-pixel.tsx";
import { CloudActDialog, type Computer } from "./cloud-act-dialog.tsx";
import { Row } from "./cloud-card.tsx";
import { copyActs, deletionSentence, isDeleted, stateNames } from "./cloud-words.ts";

export interface AskedAct {
  readonly id: string;
  readonly act: CloudAct;
  readonly madeAt: number | null;
  readonly since: number;
}

function pixelOf({ state, working }: CloudCopyView): PixelState {
  if (state === "failed") return "needs-you";
  return working ? "working" : "idle";
}

export function CopyRows({
  copies,
  pro,
  isBusy,
  asked,
  computer,
  returnFocusTo,
  onAsk,
  onAct,
  onKeep,
  onOpen,
}: {
  copies: readonly CloudCopyView[];
  pro: boolean;
  isBusy: (id: string) => boolean;
  asked: AskedAct | null;
  computer: Computer;
  returnFocusTo: string;
  onAsk: (asked: AskedAct | null) => void;
  onAct: (copy: CloudCopyView, act: CloudAct, size: CloudSize | null) => void;
  onKeep?: (copy: CloudCopyView) => void;
  onOpen?: (id: string) => void;
}) {
  const now = useSharedNow();
  const askedCopy = copies.find(
    ({ id, madeAt, since }) => id === asked?.id && madeAt === asked.madeAt && since === asked.since,
  );
  return (
    <>
      {copies.map((copy) => (
        <Row
          key={copy.id}
          testId="cloud-copy"
          pixel={pixelOf(copy)}
          onOpen={
            onOpen === undefined
              ? undefined
              : () => {
                  onOpen(copy.id);
                }
          }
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
              disabled={isBusy(copy.id)}
              testId={`cloud-${act}`}
              onClick={() => {
                if (asks) onAsk({ id: copy.id, act, madeAt: copy.madeAt, since: copy.since });
                else {
                  onAsk(null);
                  onAct(copy, act, null);
                }
              }}
            >
              {name}
            </Button>
          ))}
          {onKeep !== undefined && deletionSentence(copy, now) !== null && !isDeleted(copy) && (
            <Button
              variant="secondary"
              size="small"
              disabled={isBusy(copy.id)}
              testId="cloud-keep"
              onClick={() => {
                onKeep(copy);
              }}
            >
              Keep
            </Button>
          )}
        </Row>
      ))}
      {asked !== null && askedCopy !== undefined && (
        <CloudActDialog
          returnFocusTo={returnFocusTo}
          copy={askedCopy}
          act={asked.act}
          computer={computer}
          onClose={() => {
            onAsk(null);
          }}
          pro={pro}
          onConfirm={(size) => {
            onAsk(null);
            onAct(askedCopy, asked.act, size);
          }}
        />
      )}
    </>
  );
}
