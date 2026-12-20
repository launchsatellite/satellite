import { useState } from "react";
import type { CloudAct, CloudCopyView, CloudSize } from "../../shared/bridge-contract.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Segmented } from "../ui/segmented.tsx";

const cloudSizes: readonly CloudSize[] = [2, 4, 8];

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

export function CloudActDialog({
  copy,
  act,
  pro,
  returnFocusTo,
  onClose,
  onConfirm,
}: {
  copy: CloudCopyView;
  act: CloudAct;
  pro: boolean;
  returnFocusTo: string;
  onClose: () => void;
  onConfirm: (size: CloudSize | null) => void;
}) {
  const name = visibleText(copy.repository);
  const removes = act === "remove";
  const resizes = act === "resize";
  const [size, setSize] = useState(String(copy.size));
  const sizes = cloudSizes.filter((one) => pro || one !== 8);
  const verb = removes ? "Remove" : act === "restart" ? "Restart" : "Stop";
  return (
    <Dialog
      title={
        resizes
          ? `Change the size of the cloud copy of ${name}`
          : `${verb} the cloud copy of ${name}?`
      }
      testId="cloud-act-dialog"
      returnFocusTo={returnFocusTo}
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" testId="cloud-act-cancel" autoFocus onClick={onClose}>
            Cancel
          </Button>
          <Button
            testId="cloud-act-confirm"
            disabled={resizes && size === String(copy.size)}
            onClick={() => {
              onConfirm(sizes.find((one) => resizes && String(one) === size) ?? null);
            }}
          >
            {resizes ? "Change the size" : `${verb} the copy`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13px] break-words">
        {copy.working && <p>An agent is working in it and stops in the middle of its task.</p>}
        {resizes && (
          <Segmented
            label="Size"
            value={size}
            onChange={setSize}
            options={sizes.map((one) => ({
              value: String(one),
              label: `${String(one)} vCPU`,
              testId: `cloud-act-size-${String(one)}`,
            }))}
          />
        )}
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
          <p>
            {resizes
              ? `${String(Number(size) * 2)} GB of memory with ${size} vCPU, billed by Vercel while the copy is on. ${copy.state === "on" ? "It keeps its files, sleeps and wakes again in the new size. Its terminals and servers end." : "It takes the new size once it wakes."}`
              : act === "restart"
                ? "It keeps its files, sleeps and wakes again. Its terminals and servers end."
                : "It keeps its files and goes to sleep."}
          </p>
        )}
      </div>
    </Dialog>
  );
}
