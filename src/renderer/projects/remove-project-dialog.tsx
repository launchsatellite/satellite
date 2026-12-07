import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "../bridge/bridge-client.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";

interface RemoveProjectDialogProps {
  projectId: string;
  name: string;
  sessions: number;
  processes: number;
  onClose: () => void;
  onRemove: () => void;
}

function sessionsSentence(count: number): string {
  return count === 1
    ? "1 session or terminal running here stops first."
    : `${String(count)} sessions and terminals running here stop first.`;
}

function processesSentence(count: number): string {
  return count === 1
    ? "1 running process it started stops with it."
    : `${String(count)} running processes they started stop with them.`;
}

async function extensionDataHeld(projectId: string): Promise<boolean> {
  const result = await invoke("extensions.project-data", { projectId });
  return !result.ok || result.value.held;
}

function Row({ testId, children }: { testId?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="flex min-h-8 items-start gap-[10px] py-[6px] text-[13px]">
      <span className="mt-[6px] flex flex-none">
        <StatusPixel state="idle" />
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

export function RemoveProjectDialog({
  projectId,
  name,
  sessions,
  processes,
  onClose,
  onRemove,
}: RemoveProjectDialogProps) {
  const [extensionData, setExtensionData] = useState<boolean>();
  const [checking, setChecking] = useState(false);
  const closed = useRef(false);
  const close = () => {
    closed.current = true;
    onClose();
  };
  useEffect(() => {
    void extensionDataHeld(projectId).then(setExtensionData);
  }, [projectId]);
  const remove = async () => {
    setChecking(true);
    const now = await extensionDataHeld(projectId);
    setChecking(false);
    if (closed.current) return;
    if (now && extensionData !== true) setExtensionData(true);
    else onRemove();
  };
  return (
    <Dialog
      title={`Remove ${visibleText(name)}`}
      description="Satellite forgets this project. Its folder stays where it is."
      testId="remove-project-dialog"
      returnFocusTo={["remove-project", "about-repo"]}
      onClose={close}
      closable
      footer={
        <>
          <Button variant="ghost" onClick={close} testId="remove-project-cancel" autoFocus>
            Cancel
          </Button>
          <Button
            onClick={() => void remove()}
            disabled={extensionData === undefined || checking}
            testId="remove-project-confirm"
          >
            Remove project
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1">
        {sessions > 0 && <Row testId="remove-project-sessions">{sessionsSentence(sessions)}</Row>}
        {processes > 0 && (
          <Row testId="remove-project-processes">{processesSentence(processes)}</Row>
        )}
        {extensionData === true && (
          <Row testId="remove-project-extensions">
            What your extensions saved for this project moves to the Trash.
          </Row>
        )}
        <Row>
          Claude Code, Codex and Grok Build keep each conversation, so{" "}
          <span className="font-mono text-[12px]">claude --resume</span>,{" "}
          <span className="font-mono text-[12px]">codex resume</span> or{" "}
          <span className="font-mono text-[12px]">grok --resume</span> in the folder picks it up
          again.
        </Row>
      </div>
    </Dialog>
  );
}
