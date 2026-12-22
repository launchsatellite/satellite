import { useEffect, useState } from "react";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "./button.tsx";

export type ToastTone = "info" | "notice" | "error";
export interface ToastAction {
  label: string;
  run: () => boolean;
}
export type Notify = (message: string, tone: ToastTone, action?: ToastAction) => void;

interface ToastProps {
  message: string;
  tone: ToastTone;
  action?: ToastAction | undefined;
  onDismiss: () => void;
}

const showMs = 6000;

export function Toast({ message, tone, action, onDismiss }: ToastProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(onDismiss, showMs);
    return () => {
      clearTimeout(timer);
    };
  }, [paused, onDismiss, message]);
  return (
    <div
      data-testid="toast"
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onMouseEnter={() => {
        setHovered(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
      }}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      className="fixed bottom-4 left-1/2 phone:bottom-[calc(16px+env(safe-area-inset-bottom))] phone:w-max z-[60] flex max-w-[min(420px,calc(100%-32px))] -translate-x-1/2 items-center gap-[10px] rounded-[10px] border border-line bg-raised py-[10px] pr-[10px] pl-3 text-[13px] font-medium text-fg shadow-raised"
    >
      {tone === "error" && (
        <span className="size-2 flex-none forced-color-adjust-none rounded-[2px] bg-danger" />
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">{visibleText(message)}</span>
      {action !== undefined && (
        <Button
          variant="link"
          className="flex-none"
          onClick={() => {
            if (action.run()) onDismiss();
          }}
          testId="toast-action"
        >
          {action.label}
        </Button>
      )}
      <Button
        onClick={onDismiss}
        variant="ghost"
        size="small"
        icon="close"
        label="Dismiss"
        testId="toast-dismiss"
      />
    </div>
  );
}
