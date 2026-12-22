import { visibleText } from "../../shared/visible-text.ts";

export interface LineTotals {
  added: number;
  removed: number;
}

export function lineWords({ added, removed }: LineTotals, base: string | null = null): string {
  const words = `${String(added)} added, ${String(removed)} removed`;
  return base === null ? words : `${words} against ${visibleText(base)}`;
}

export function LineCounts({ lines }: { lines: LineTotals }) {
  return (
    <span aria-hidden="true" className="flex gap-[6px] font-mono">
      <span className="text-addfg">+{lines.added}</span>
      <span className="text-delfg">−{lines.removed}</span>
    </span>
  );
}
