import { useState } from "react";
import type { CloudAct, CloudCopyView, CloudView } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { invoke } from "../bridge/bridge-client.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import type { PixelState } from "../ui/status-pixel.tsx";
import { Row, type Ask } from "./cloud-card.tsx";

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

export function unpushedSentence(unpushed: string): string {
  if (unpushed === "") return "Everything it committed is pushed.";
  const parts = unpushed.split(" ");
  const rest = parts.find((part) => part.startsWith("~"))?.slice(1);
  const names = parts.filter((part) => part !== "?" && !part.startsWith("~")).map(visibleText);
  const more =
    rest === undefined
      ? []
      : [names.length === 0 ? `${rest} ${rest === "1" ? "place" : "places"}` : `${rest} more`];
  const places = [...(names.length === 0 ? [] : [names.join(", ")]), ...more].join(" and ");
  const named = `It holds work that isn't pushed, in ${places}.`;
  if (parts.includes("?")) {
    return places === ""
      ? "Satellite can't tell whether it holds work that isn't pushed."
      : `${named} That's from its last check, so it can hold more.`;
  }
  return places === "" ? "It holds work that isn't pushed." : named;
}

function AskDialog({
  copy,
  act,
  onClose,
  onConfirm,
}: {
  copy: CloudCopyView;
  act: CloudAct;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const name = visibleText(copy.repository);
  const removes = act === "remove";
  return (
    <Dialog
      title={removes ? `Remove the cloud copy of ${name}?` : `Stop the cloud copy of ${name}?`}
      testId="cloud-act-dialog"
      returnFocusTo={["cloud-copies"]}
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" testId="cloud-act-cancel" autoFocus onClick={onClose}>
            Cancel
          </Button>
          <Button testId="cloud-act-confirm" onClick={onConfirm}>
            {removes ? "Remove the copy" : "Stop the copy"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13px] break-words">
        {copy.working && <p>An agent is working in it and stops in the middle of its task.</p>}
        {removes ? (
          <>
            <p data-testid="cloud-act-unpushed">{unpushedSentence(copy.unpushed)}</p>
            <p>
              Its files and the sign-ins stored in it are deleted from Vercel for good. The project
              on this computer stays as it is.
            </p>
            <p>
              To end those sign-ins everywhere, open your account&apos;s settings on github.com and
              with each agent you signed in.
            </p>
          </>
        ) : (
          <p>It keeps its files and goes to sleep.</p>
        )}
      </div>
    </Dialog>
  );
}

export function CloudCopies({ view, busy, ask }: { view: CloudView; busy: boolean; ask: Ask }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const { read, problem, list } = view.copies;
  const askedCopy = list.find(({ id }) => id === asked?.id);
  const run = ({ id, unpushed }: CloudCopyView, act: CloudAct) => {
    setAsked(null);
    ask(() => invoke("cloud.act", { copy: id, act, unpushed }));
  };
  const action = (copy: CloudCopyView, act: CloudAct, name: string, asks: boolean) => (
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
  );
  const unmade = ({ state, step }: CloudCopyView) => state === "failed" && step === "start";
  const settled = (copy: CloudCopyView) =>
    !["waking", "stopping", "removing"].includes(copy.state) &&
    !unmade(copy) &&
    !(copy.state === "making" && copy.step === "start");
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
          {copy.state === "failed" &&
            copy.step === "failed" &&
            action(copy, "retry", "Try again", false)}
          {(copy.state === "asleep" || (copy.state === "failed" && copy.step === null)) &&
            action(copy, "wake", "Wake", false)}
          {settled(copy) &&
            copy.state !== "asleep" &&
            !(copy.state === "failed" && copy.step === null) &&
            action(copy, "stop", "Stop", copy.working)}
          {settled(copy) && action(copy, "remove", "Remove…", true)}
        </Row>
      ))}
      {asked !== null && askedCopy !== undefined && (
        <AskDialog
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
