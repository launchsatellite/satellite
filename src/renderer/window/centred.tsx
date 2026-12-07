import type { ReactNode } from "react";
import { Twin } from "../ui/lockup.tsx";

interface CentredProps {
  title: string;
  lead?: string;
  below: ReactNode;
  hero?: boolean;
  children: ReactNode;
}

export function Centred({ title, lead, below, hero = false, children }: CentredProps) {
  const heading = (
    <div className="flex flex-col items-center text-center">
      <Twin height={hero ? 48 : 36} />
      <h2
        className={
          hero
            ? "mt-6 font-display text-[44px] leading-[1.05] font-bold tracking-[-0.04em] text-balance"
            : "mt-6 font-display text-[32px] leading-9 font-bold tracking-[-0.03em] text-balance"
        }
      >
        {title}
      </h2>
      {lead !== undefined && (
        <p
          className={`max-w-full break-words text-fg2 ${hero ? "mt-3 text-[16px]" : "mt-2 text-[13px]"}`}
        >
          {lead}
        </p>
      )}
    </div>
  );
  if (hero) {
    return (
      <div className="mx-auto grid min-h-full w-full max-w-[760px] grid-cols-[minmax(0,1fr)] grid-rows-[minmax(48px,2fr)_auto_minmax(48px,3fr)] justify-items-center px-8">
        <div
          data-plate=""
          className="row-start-2 flex max-w-full min-w-0 flex-col gap-8 bg-bg px-14 pt-10 pb-9"
        >
          {heading}
          {children}
          {below}
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto grid h-full w-full max-w-[760px] grid-cols-[minmax(0,1fr)] grid-rows-[minmax(32px,2fr)_auto_minmax(min-content,3fr)] px-8">
      <div className="row-start-2 flex flex-col gap-8">
        {heading}
        {children}
      </div>
      <div className="row-start-3 flex min-w-0 flex-col gap-3 pt-4 pb-12">{below}</div>
    </div>
  );
}
