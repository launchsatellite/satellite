import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { visibleText } from "../../shared/visible-text.ts";
import { Button } from "../ui/button.tsx";
import { VisibleName } from "../ui/visible-name.tsx";
import { Centred } from "./centred.tsx";
import { TopRow, type Frame } from "./top-row.tsx";

interface ParentRepo {
  name: string;
  tooltip?: string;
  testId?: string;
  onOpen?: () => void;
}

interface PageProps {
  parent?: ParentRepo;
  here: ReactNode;
  title: string;
  lead?: string;
  testId: string;
  returnTo?: string;
  onBack?: () => void;
  frame: Frame;
  edges: { left: number; right: number };
  start: ReactNode;
  focusFirst: string;
  below?: ReactNode;
  end?: ReactNode;
  bar?: ReactNode;
  children: ReactNode;
}

const heldElsewhere = "[role='dialog'], [data-popup] [data-open], [data-menu-opening]";
const stay = () => undefined;

export function usePageEscape(onBack: () => void, root?: RefObject<HTMLElement | null>): void {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  }, [onBack]);
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      if (document.activeElement?.closest(".xterm") != null) return;
      if (document.querySelector(heldElsewhere) !== null) return;
      if (root?.current?.closest("[inert]") != null) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", press);
    return () => {
      document.removeEventListener("keydown", press);
    };
  }, [root]);
}

export function useReturnFocus(
  root: RefObject<HTMLElement | null>,
  first: string,
  fallback: string,
): void {
  useLayoutEffect(() => {
    const opener = document.activeElement;
    root.current?.querySelector<HTMLElement>(first)?.focus();
    return () => {
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        if (
          opener instanceof HTMLElement &&
          opener !== document.body &&
          opener.isConnected &&
          opener.checkVisibility()
        ) {
          opener.focus();
          return;
        }
        document.querySelector<HTMLElement>(`[data-testid="${fallback}"]`)?.focus();
      });
    };
  }, [root, first, fallback]);
}

function ParentName({ name }: { name: string }) {
  return (
    <span dir="ltr" className="min-w-0 truncate [unicode-bidi:isolate]">
      <VisibleName text={name} />
    </span>
  );
}

function Breadcrumb({ parent, here }: { parent?: ParentRepo; here: ReactNode }) {
  return (
    <nav aria-label="Breadcrumb" data-testid="breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center text-[14px] whitespace-nowrap">
        {parent !== undefined && (
          <li className="flex min-w-0 items-center text-dim">
            {parent.onOpen === undefined ? (
              <ParentName name={parent.name} />
            ) : (
              <Button
                variant="ghost"
                size="small"
                tooltip={parent.tooltip ?? `Show the agents of ${visibleText(parent.name)}`}
                onClick={parent.onOpen}
                testId={parent.testId ?? "breadcrumb-repo"}
                className="-ml-1 min-w-0 px-1 text-[14px] font-normal text-dim hover:text-fg"
              >
                <ParentName name={parent.name} />
              </Button>
            )}
            <span
              aria-hidden="true"
              className={`flex-none pr-1 ${parent.onOpen === undefined ? "pl-1" : ""}`}
            >
              /
            </span>
          </li>
        )}
        <li aria-current="page" className="flex min-w-0 items-center gap-[6px] font-semibold">
          {here}
        </li>
      </ol>
    </nav>
  );
}

export function Page({
  parent,
  here,
  title,
  lead,
  testId,
  returnTo = "sidebar-new-workspace",
  onBack: leave,
  frame,
  edges,
  start,
  focusFirst,
  below,
  end,
  bar,
  children,
}: PageProps) {
  const body = useRef<HTMLElement>(null);
  const onBack = leave ?? stay;
  usePageEscape(onBack);
  useReturnFocus(body, focusFirst, returnTo);
  return (
    <section
      ref={body}
      data-testid={testId}
      aria-label={title}
      className="flex min-h-0 flex-1 flex-col"
    >
      <TopRow
        frame={frame}
        left={edges.left}
        right={edges.right}
        pad={[16, 10]}
        className="h-12 min-w-0 gap-[10px] border-b border-line phone:h-13 phone:gap-1 phone:bg-win"
      >
        {start}
        <Button
          variant="ghost"
          size="small"
          icon="arrow-left"
          label="Back"
          tooltip="Back"
          shortcut={leave === undefined ? undefined : "Esc"}
          disabled={leave === undefined}
          onClick={onBack}
          testId={`${testId}-back`}
          className="flex-none phone:-ml-2 phone:[&_svg]:size-5"
        />
        <Breadcrumb parent={parent} here={here} />
        {end !== undefined && (
          <>
            <span className="flex-1" />
            {end}
          </>
        )}
      </TopRow>
      {bar}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {below === undefined ? (
          <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-8 pt-8 pb-12 phone:px-4 phone:pt-5">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-[22px] leading-7 font-bold tracking-[-0.02em] phone:sr-only">
                {title}
              </h2>
              {lead !== undefined && <p className="text-[13px] text-fg2">{lead}</p>}
            </div>
            {children}
          </div>
        ) : (
          <Centred title={title} lead={lead} below={below}>
            {children}
          </Centred>
        )}
      </div>
    </section>
  );
}
