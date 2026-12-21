import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "cn";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Icon } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

interface TabsProps {
  label: string;
  value: string | null;
  onChange: (value: string) => void;
  testId: string;
  className?: string;
  children: ReactNode;
}

interface TabClose {
  label: string;
  testId: string;
  onClose: () => void;
}

interface TabProps {
  value: string;
  id: string;
  testId: string;
  panel?: string;
  label?: string;
  tooltip?: string;
  description?: string;
  close?: TabClose;
  onPress?: () => void;
  className?: string;
  children: ReactNode;
  [data: `data-${string}`]: string | number | undefined;
}

const Shown = createContext<{ value: string | null; focusInside: boolean }>({
  value: null,
  focusInside: false,
});

function focusSelectedIfLost(list: Element | null): void {
  requestAnimationFrame(() => {
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && focused.isConnected) return;
    list?.querySelector<HTMLElement>("[role='tab'][aria-selected='true']")?.focus();
  });
}

export function Tabs({ label, value, onChange, testId, className, children }: TabsProps) {
  const list = useRef<HTMLDivElement>(null);
  const [focusInside, setFocusInside] = useState(false);
  useEffect(() => {
    const follow = (event: FocusEvent) => {
      setFocusInside(event.target instanceof Node && list.current?.contains(event.target) === true);
    };
    document.addEventListener("focusin", follow);
    return () => {
      document.removeEventListener("focusin", follow);
    };
  }, []);
  return (
    <TabsPrimitive.Root
      value={value}
      onValueChange={(next: unknown) => {
        if (typeof next === "string") onChange(next);
      }}
      className="contents"
    >
      <TabsPrimitive.List
        aria-label={label}
        data-testid={testId}
        ref={list}
        onBlur={(event) => {
          setFocusInside(event.currentTarget.contains(event.relatedTarget));
        }}
        className={cn("flex items-center gap-0.5", className)}
      >
        <Shown value={{ value, focusInside }}>{children}</Shown>
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}

export function Tab({
  value,
  id,
  testId,
  panel,
  label,
  tooltip,
  description,
  close,
  onPress,
  className,
  children,
  ...data
}: TabProps) {
  const shown = useContext(Shown);
  const selected = shown.value === value;
  const stop = shown.focusInside || shown.value === null ? {} : { tabIndex: selected ? 0 : -1 };
  const root = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  useLayoutEffect(() => {
    const element = root.current;
    return () => {
      if (!closing.current || element?.contains(document.activeElement) !== true) return;
      focusSelectedIfLost(element.closest("[role='tablist']"));
    };
  }, []);
  const closeTab = () => {
    if (close === undefined) return;
    closing.current = true;
    close.onClose();
  };
  const press = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Delete" || close === undefined) return;
    event.preventDefault();
    closeTab();
  };
  return (
    <div
      ref={root}
      role="presentation"
      className={cn(
        "group flex h-7 w-40 flex-none items-center rounded-[6px] text-[12px] font-medium whitespace-nowrap phone:h-11 phone:text-[13px]",
        selected ? "bg-sel text-fg" : "text-dim hover:bg-hover",
        className,
      )}
    >
      <Tooltip text={tooltip}>
        <TabsPrimitive.Tab
          {...data}
          {...stop}
          value={value}
          id={id}
          aria-controls={panel}
          aria-label={label}
          aria-description={description}
          aria-keyshortcuts={close === undefined ? undefined : "Delete"}
          data-testid={testId}
          onKeyDown={press}
          onClick={onPress}
          className={cn(
            "flex h-full min-w-0 flex-1 items-center gap-[6px] rounded-[6px] pl-[9px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
            close === undefined ? "pr-[9px]" : "pr-1",
          )}
        >
          {children}
        </TabsPrimitive.Tab>
      </Tooltip>
      {close !== undefined && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          aria-label={close.label}
          data-testid={close.testId}
          onClick={() => {
            root.current?.querySelector<HTMLElement>("[role='tab']")?.focus();
            closeTab();
          }}
          className={`group/close flex size-6 flex-none items-center rounded-[4px] text-dim outline-none ${selected ? "" : "opacity-0 touch:opacity-100 group-hover:opacity-100 phone:hidden"}`}
        >
          <span className="flex size-5 items-center justify-center rounded-[4px] group-hover/close:bg-fg/20 group-hover/close:text-fg group-focus-visible/close:outline-2 group-focus-visible/close:outline-offset-2 group-focus-visible/close:outline-accent">
            <Icon name="close" size={12} />
          </span>
        </button>
      )}
    </div>
  );
}
