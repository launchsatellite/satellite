import type { ChangesList } from "../../shared/bridge-contract.ts";
import { VisibleName } from "../ui/visible-name.tsx";

type CommitList = NonNullable<ChangesList["commits"]>;

export function commitCount({ entries, more }: CommitList): string {
  return `${String(entries.length)}${more ? "+" : ""}`;
}

export function CommitsSummary({
  commits,
  base,
}: {
  commits: CommitList | null;
  base: string | null;
}) {
  if (commits === null) return <>Couldn&apos;t read them</>;
  if (commits.recent || base === null) return <>Most recent</>;
  return (
    <span dir="ltr" className="truncate [unicode-bidi:isolate]">
      since <VisibleName text={base} />
    </span>
  );
}

export function CommitsPanel({ commits }: { commits: CommitList | null }) {
  if (commits === null) {
    return (
      <p data-testid="commits-unavailable" className="px-4 py-1 text-[12px] text-fg2">
        Satellite couldn&apos;t read the commits. It tries again shortly.
      </p>
    );
  }
  return (
    <>
      <ul data-testid="commits" aria-label="Commits" className="flex flex-col">
        {commits.entries.map(({ oid, subject }, index) => (
          <li
            key={`${oid}-${String(index)}`}
            data-testid={`commit-${String(index)}`}
            className="flex h-7 min-w-0 items-center gap-[10px] px-4 text-[12.5px]"
          >
            <span className="flex-none font-mono text-[11px] text-dim">{oid}</span>
            <span dir="ltr" className="min-w-0 truncate text-fg2 [unicode-bidi:isolate]">
              {subject === "" ? "No message" : <VisibleName text={subject} />}
            </span>
          </li>
        ))}
      </ul>
      {commits.more && !commits.recent && (
        <p data-testid="commits-more" className="px-4 pt-1 text-[12px] text-dim">
          Older commits on this branch aren&apos;t listed.
        </p>
      )}
    </>
  );
}
