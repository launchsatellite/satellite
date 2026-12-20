import { useState } from "react";
import { CopyProblem, CopyProgress } from "../renderer/cloud/add-cloud-copy.tsx";
import { copyActs, type CopyAct } from "../renderer/cloud/cloud-words.ts";
import { LinkDialog } from "../renderer/sessions/link-dialog.tsx";
import { Button } from "../renderer/ui/button.tsx";
import { useSharedNow } from "../renderer/ui/shared-now.ts";
import type { Notify } from "../renderer/ui/toast.tsx";
import type { CloudCopyView } from "../shared/bridge-contract.ts";
import { oneTimeCodeIn } from "./github-text.ts";
import { useBackCloses } from "./use-back-closes.ts";
import type { WebPlaces } from "./web-places.ts";

export const copyCodeWith = (notify: Notify) => (printed: string) => {
  const code = oneTimeCodeIn(printed);
  if (code === null) {
    notify("No code shows in the sign-in yet.", "error");
    return;
  }
  void navigator.clipboard.writeText(code).then(
    () => {
      notify("Copied the code. Paste it on GitHub.", "info");
    },
    () => {
      notify("The browser didn't let Satellite copy. Select the code instead.", "error");
    },
  );
};

export function WebCopySteps({
  copy,
  places,
  onAct,
  notify,
}: {
  copy: CloudCopyView;
  places: WebPlaces;
  onAct: (act: CopyAct) => void;
  notify: Notify;
}) {
  const now = useSharedNow();
  const [link, setLink] = useState<string | null>(null);
  useBackCloses(places, link !== null, () => {
    setLink(null);
  });
  const offered =
    copy.state === "failed"
      ? copyActs(copy, now).filter(({ act }) => act === "retry" || act === "remove")
      : [];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div
        data-testid="web-copy-steps"
        className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 py-6 min-[700px]:px-8"
      >
        <CopyProgress
          copy={copy}
          onAskLink={setLink}
          onCopyCode={copyCodeWith(notify)}
          notify={notify}
        />
        {copy.problem !== null && <CopyProblem problem={copy.problem} />}
        {offered.length > 0 && (
          <div className="flex flex-wrap gap-3">
            {offered.map((one) => (
              <Button
                key={one.act}
                variant={one.act === "remove" ? "secondary" : "primary"}
                testId={`web-copy-${one.act}`}
                onClick={() => {
                  onAct(one);
                }}
              >
                {one.name}
              </Button>
            ))}
          </div>
        )}
      </div>
      {link !== null && (
        <LinkDialog
          key={link}
          address={link}
          description="The text in the terminal points to this address. Check it before you open it."
          onClose={() => {
            setLink(null);
          }}
          notify={notify}
        />
      )}
    </div>
  );
}
