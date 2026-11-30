import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { pastedLines } from "./pasted-text.ts";

interface PasteDialogProps {
  text: string;
  onClose: () => void;
  onConfirm: () => void;
}

export function PasteDialog({ text, onClose, onConfirm }: PasteDialogProps) {
  const lines = pastedLines(text);
  return (
    <Dialog
      title={`Paste ${String(lines.length)} lines into the terminal?`}
      description="The terminal can run each line as soon as it is pasted. This is all of it."
      testId="paste-dialog"
      returnFocusTo={["terminal"]}
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" onClick={onClose} testId="paste-cancel" autoFocus>
            Cancel
          </Button>
          <Button onClick={onConfirm} testId="paste-confirm">
            Paste
          </Button>
        </>
      }
    >
      <div
        data-testid="paste-text"
        tabIndex={0}
        role="group"
        aria-label="Text to paste"
        className="max-h-[240px] overflow-y-auto rounded-[6px] border border-ctl bg-side px-2 py-1 font-mono text-[12px] text-fg focus-visible:outline-2 focus-visible:outline-accent"
      >
        {lines.map((line, index) => (
          <div key={index} dir="ltr" className="min-h-[1lh] break-all whitespace-pre-wrap">
            <VisibleName text={line} />
          </div>
        ))}
      </div>
    </Dialog>
  );
}
