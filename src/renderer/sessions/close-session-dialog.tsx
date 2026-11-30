import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { closeSentence, type CloseFacts } from "./close-question.ts";
import type { Program } from "./session-names.ts";

interface CloseSessionDialogProps {
  program: Program;
  agentName: string;
  name: string;
  place: string | undefined;
  facts: CloseFacts;
  onClose: () => void;
  onConfirm: () => void;
}

export function CloseSessionDialog({
  program,
  agentName,
  name,
  place,
  facts,
  onClose,
  onConfirm,
}: CloseSessionDialogProps) {
  const shown = visibleText(name);
  return (
    <Dialog
      title={`Close ${place === undefined ? shown : `${shown} in ${visibleText(place)}`}?`}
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
            {program === "shell" ? "Close terminal" : "Close session"}
          </Button>
        </>
      }
    >
      <p data-testid="close-session-sentence" className="text-[13px] break-words">
        {closeSentence(facts, program, agentName)}
      </p>
    </Dialog>
  );
}
