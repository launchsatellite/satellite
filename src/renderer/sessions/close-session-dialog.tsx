import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { closeSentence, type CloseFacts } from "./close-question.ts";

interface CloseSessionDialogProps {
  number: number;
  place: string | undefined;
  facts: CloseFacts;
  onClose: () => void;
  onConfirm: () => void;
}

export function CloseSessionDialog({
  number,
  place,
  facts,
  onClose,
  onConfirm,
}: CloseSessionDialogProps) {
  const name = `Session ${String(number)}`;
  return (
    <Dialog
      title={`Close ${place === undefined ? name : `${name} in ${visibleText(place)}`}?`}
      testId="close-session-dialog"
      returnFocusTo={["terminal", "new-session"]}
      onClose={onClose}
      closable
      footer={
        <>
          <Button variant="ghost" onClick={onClose} testId="close-session-cancel" autoFocus>
            Cancel
          </Button>
          <Button onClick={onConfirm} testId="close-session-confirm">
            Close session
          </Button>
        </>
      }
    >
      <p data-testid="close-session-sentence" className="text-[13px] break-words">
        {closeSentence(facts)}
      </p>
    </Dialog>
  );
}
