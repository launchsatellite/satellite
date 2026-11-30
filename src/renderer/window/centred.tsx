import type { ReactNode } from "react";
import { Twin } from "../ui/lockup.tsx";

interface CentredProps {
  title: string;
  lead?: string;
  below: ReactNode;
  children: ReactNode;
}

export function Centred({ title, lead, below, children }: CentredProps) {
  return (
    <div className="mx-auto grid h-full w-full max-w-[760px] grid-cols-[minmax(0,1fr)] grid-rows-[minmax(32px,1fr)_auto_minmax(min-content,1fr)] px-8">
      <div className="row-start-2 flex flex-col gap-8">
        <div className="flex flex-col items-center text-center">
          <Twin height={36} />
          <h2 className="mt-6 font-display text-[32px] leading-9 font-bold tracking-[-0.03em] text-balance">
            {title}
          </h2>
          {lead !== undefined && (
            <p className="mt-2 max-w-full text-[13px] break-words text-fg2">{lead}</p>
          )}
        </div>
        {children}
      </div>
      <div className="row-start-3 flex min-w-0 flex-col gap-3 pt-4 pb-12">{below}</div>
    </div>
  );
}
