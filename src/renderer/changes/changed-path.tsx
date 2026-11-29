import type { ChangedFile } from "../../shared/bridge-contract.ts";
import { VisibleName } from "../ui/visible-name.tsx";

export function ChangedPath({ path }: { path: string }) {
  const slash = path.lastIndexOf("/");
  return (
    <>
      <span className="min-w-0 shrink-[1000] truncate text-left text-dim [direction:rtl]">
        <span dir="ltr" className="[unicode-bidi:isolate]">
          <VisibleName text={path.slice(0, slash + 1)} />
        </span>
      </span>
      <span className="max-w-full min-w-[4ch] flex-none truncate text-fg">
        <VisibleName text={path.slice(slash + 1)} />
      </span>
    </>
  );
}

export function ChangedCounts({ file, testId }: { file: ChangedFile; testId: string }) {
  return (
    <span
      aria-hidden
      data-testid={testId}
      className="flex flex-none gap-[6px] font-mono text-[12px]"
    >
      {file.added !== null && file.added > 0 && <span className="text-addfg">+{file.added}</span>}
      {file.removed !== null && file.removed > 0 && (
        <span className="text-delfg">−{file.removed}</span>
      )}
    </span>
  );
}
