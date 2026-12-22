import type { Notify } from "../renderer/ui/toast.tsx";
import { terminalInput } from "./soft-keyboard.ts";

interface StripKey {
  readonly name: string;
  readonly face: string;
  readonly key: string;
  readonly code: number;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
}

const stripKeys: readonly StripKey[] = [
  { name: "Esc", face: "Esc", key: "Escape", code: 27 },
  { name: "Tab", face: "Tab", key: "Tab", code: 9 },
  { name: "Shift+Tab", face: "⇧Tab", key: "Tab", code: 9, shiftKey: true },
  { name: "Left", face: "←", key: "ArrowLeft", code: 37 },
  { name: "Up", face: "↑", key: "ArrowUp", code: 38 },
  { name: "Down", face: "↓", key: "ArrowDown", code: 40 },
  { name: "Right", face: "→", key: "ArrowRight", code: 39 },
  { name: "Ctrl+C", face: "^C", key: "c", code: 67, ctrlKey: true },
  { name: "Enter", face: "⏎", key: "Enter", code: 13 },
];

function press({ key, code, ctrlKey = false, shiftKey = false }: StripKey): void {
  const terminal = terminalInput();
  for (const type of ["keydown", "keyup"]) {
    const event = new KeyboardEvent(type, {
      ...{ key, ctrlKey, shiftKey },
      ...{ bubbles: true, cancelable: true },
    });
    Object.defineProperty(event, "keyCode", { value: code });
    terminal?.dispatchEvent(event);
  }
}

async function paste(notify: Notify): Promise<void> {
  const terminal = terminalInput();
  if (terminal === null) return;
  const text = await navigator.clipboard.readText().catch(() => null);
  if (text === null) {
    notify("The browser didn't let Satellite read your clipboard, so nothing was pasted.", "error");
    return;
  }
  if (text === "") {
    notify("Your clipboard holds no text to paste.", "error");
    return;
  }
  if (!terminal.checkVisibility()) {
    notify("That terminal isn't on screen any more, so nothing was pasted.", "error");
    return;
  }
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  terminal.dispatchEvent(
    new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
  );
}

function Key({ name, face, onPress }: { name: string; face: string; onPress: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={name}
      data-testid={`key-${name.toLowerCase().replace("+", "-")}`}
      onClick={onPress}
      className="group flex h-12 min-w-[50px] flex-1 touch-manipulation items-center px-[3px] select-none"
    >
      <span className="grid h-9 flex-1 place-items-center rounded-[8px] border border-ctl bg-bg font-mono text-[12px] font-medium text-fg2 group-active:bg-sel group-active:text-fg">
        {face}
      </span>
    </button>
  );
}

export function KeyStrip({ notify }: { notify: Notify }) {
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
        <Key
          key={one.name}
          name={one.name}
          face={one.face}
          onPress={() => {
            press(one);
          }}
        />
      ))}
      <Key
        name="Paste"
        face="Paste"
        onPress={() => {
          void paste(notify);
        }}
      />
    </div>
  );
}
