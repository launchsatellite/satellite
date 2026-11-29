export interface LineTotals {
  added: number;
  removed: number;
}

export function lineWords({ added, removed }: LineTotals): string {
  return `${String(added)} added, ${String(removed)} removed`;
}

export function LineCounts({ lines }: { lines: LineTotals }) {
  return (
    <span aria-hidden="true" className="flex gap-[6px] font-mono">
      <span className="text-addfg">+{lines.added}</span>
      <span className="text-delfg">−{lines.removed}</span>
    </span>
  );
}
