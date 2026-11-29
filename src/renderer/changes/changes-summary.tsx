import { changeTotals } from "./change-totals.ts";
import { LineCounts, lineWords } from "./line-counts.tsx";
import type { ListedChanges } from "./use-changes.ts";

export function changeCount({ list, error }: ListedChanges): string | undefined {
  if (error !== null || list?.changes.kind !== "files") return undefined;
  const { files, more, longPaths, untrackedLeftOut } = list.changes;
  return `${String(files.length + more + longPaths)}${untrackedLeftOut ? "+" : ""}`;
}

export function ChangesSummary({ listed }: { listed: ListedChanges }) {
  const { list, error } = listed;
  if (error !== null) return <>Couldn&apos;t read them</>;
  if (list === undefined) return <>Reading</>;
  if (list.changes.kind === "unavailable") return <>No comparison</>;
  const totals = changeTotals(list);
  if (totals === null) return <>Not all counted</>;
  if (list.changes.files.length === 0) return <>No changes</>;
  return (
    <span data-testid="changes-totals">
      <span className="sr-only">{lineWords(totals)}</span>
      <LineCounts lines={totals} />
    </span>
  );
}
