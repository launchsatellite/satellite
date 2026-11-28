import { useEffect, useState } from "react";

function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") === true;
}

export function useFileDrop<Zone extends string>(
  zoneOf: (target: Node) => Zone | null,
  onFiles: (files: File[]) => void,
): Zone | null {
  const [zone, setZone] = useState<Zone | null>(null);
  useEffect(() => {
    const zoneUnder = (event: DragEvent) =>
      carriesFiles(event) && event.target instanceof Node ? zoneOf(event.target) : null;
    const over = (event: DragEvent) => {
      const under = zoneUnder(event);
      if (event.dataTransfer !== null && (under !== null || !event.defaultPrevented)) {
        event.dataTransfer.dropEffect = under === null ? "none" : "copy";
      }
      event.preventDefault();
      setZone(under);
    };
    const hide = () => {
      setZone(null);
    };
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) hide();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    const drop = (event: DragEvent) => {
      event.preventDefault();
      hide();
      if (zoneUnder(event) !== null) onFiles([...(event.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragover", over, true);
    window.addEventListener("dragleave", leave, true);
    window.addEventListener("drop", drop, true);
    window.addEventListener("dragend", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("dragleave", leave, true);
      window.removeEventListener("drop", drop, true);
      window.removeEventListener("dragend", hide, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("keydown", escape, true);
    };
  }, [zoneOf, onFiles]);
  return zone;
}

export function DropTarget({ label, testId }: { label: string; testId: string }) {
  return (
    <div
      data-testid={testId}
      aria-hidden="true"
      className="pointer-events-none absolute inset-1 z-30 grid place-items-center rounded-[6px] border-2 border-dashed border-accent bg-accent/15 p-3"
    >
      <p className="max-w-full rounded-[10px] border border-line bg-raised px-3 py-2 text-center text-[13px] font-semibold text-fg shadow-raised">
        {label}
      </p>
    </div>
  );
}
