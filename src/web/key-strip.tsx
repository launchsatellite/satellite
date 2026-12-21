import { terminalInput } from "./soft-keyboard.ts";

interface StripKey {
  readonly name: string;
  readonly face: string;
  readonly key: string;
  readonly code: number;
  readonly ctrlKey?: boolean;
}

const stripKeys: readonly StripKey[] = [
  { name: "Esc", face: "Esc", key: "Escape", code: 27 },
  { name: "Tab", face: "Tab", key: "Tab", code: 9 },
  { name: "Left", face: "←", key: "ArrowLeft", code: 37 },
  { name: "Up", face: "↑", key: "ArrowUp", code: 38 },
  { name: "Down", face: "↓", key: "ArrowDown", code: 40 },
  { name: "Right", face: "→", key: "ArrowRight", code: 39 },
  { name: "Ctrl+C", face: "^C", key: "c", code: 67, ctrlKey: true },
  { name: "Enter", face: "⏎", key: "Enter", code: 13 },
];

function press({ key, code, ctrlKey = false }: StripKey): void {
  const terminal = terminalInput();
  for (const type of ["keydown", "keyup"]) {
    const event = new KeyboardEvent(type, { key, ctrlKey, bubbles: true, cancelable: true });
    Object.defineProperty(event, "keyCode", { value: code });
    terminal?.dispatchEvent(event);
  }
}

export function KeyStrip() {
  return (
    <div
      role="toolbar"
      aria-label="Keys for the terminal"
      data-testid="key-strip"
      className="flex flex-none overflow-x-auto overscroll-x-contain border-t border-line bg-win px-1 [scrollbar-width:none]"
      onPointerDown={(event) => {
        event.preventDefault();
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      {stripKeys.map((one) => (
        <button
          key={one.name}
          type="button"
          tabIndex={-1}
          aria-label={one.name}
          data-testid={`key-${one.name.toLowerCase().replace("+", "-")}`}
          onClick={() => {
            press(one);
          }}
          className="group flex h-12 min-w-11 flex-1 touch-manipulation items-center px-[3px] select-none"
        >
          <span className="grid h-9 flex-1 place-items-center rounded-[8px] border border-ctl bg-bg font-mono text-[12px] font-medium text-fg2 group-active:bg-sel group-active:text-fg">
            {one.face}
          </span>
        </button>
      ))}
    </div>
  );
}
