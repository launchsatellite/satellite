import type { AgentKey } from "../../shared/bridge-contract.ts";
import type { CuratedThemeId } from "../../shared/themes/curated-themes.ts";
import {
  keyboardPlatform,
  matchesShortcut,
  shortcutLabel,
  type KeyPress,
  type KeyboardPlatform,
  type Shortcut,
} from "./shortcuts.ts";

type TileNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type CommandId =
  | "palette.commands"
  | "agents.show"
  | "inbox.show"
  | "project.agents"
  | "board.even-out"
  | "palette.switcher"
  | "focus.sidebar"
  | "sidebar.toggle"
  | "rail.toggle"
  | "focus.repository"
  | "focus.terminal"
  | "project.add"
  | "project.about"
  | "project.remove"
  | "project.pin"
  | "project.up"
  | "project.down"
  | "deck.show"
  | "workspace.new"
  | "workspace.archive"
  | "workspace.archive-merged"
  | "session.new"
  | `agent.${AgentKey}`
  | "session.close"
  | "session.next"
  | "session.previous"
  | "session.left"
  | "session.right"
  | "terminal.open"
  | `extension.show-${string}`
  | `extension.open-${string}`
  | "extension.reload"
  | "settings.show"
  | "window.zoom-in"
  | "window.zoom-out"
  | "window.actual-size"
  | "profiles.new"
  | "tools.check"
  | "guide.show"
  | "updates.restart"
  | "updates.changes"
  | "theme.system"
  | "theme.light"
  | "theme.dark"
  | `theme.${CuratedThemeId}`
  | "notifications.off"
  | "notifications.on"
  | "answer-cards.off"
  | "answer-cards.on"
  | "inbox.next"
  | "files.show"
  | "files.open"
  | "changes.show"
  | "changes.branch"
  | "changes.uncommitted"
  | "changes.inline"
  | "changes.side-by-side"
  | "pull-request.show"
  | "pull-request.open"
  | "processes.show"
  | `tile.focus-${TileNumber}`
  | "tile.fill";

export interface Command {
  id: CommandId;
  title: string;
  shortcut?: Shortcut;
  available: boolean;
  run: () => void;
}

export interface CommandRegistry {
  readonly commands: readonly Command[];
  get: (id: CommandId) => Command | undefined;
  forKey: (press: KeyPress, platform: KeyboardPlatform) => Command | undefined;
}

export function createCommandRegistry(commands: readonly Command[]): CommandRegistry {
  const byId = new Map<CommandId, Command>();
  const shortcuts = new Set<string>();
  for (const command of commands) {
    if (byId.has(command.id)) throw new Error(`Two commands share the id ${command.id}.`);
    byId.set(command.id, command);
    if (command.shortcut === undefined) continue;
    const key = shortcutLabel(command.shortcut, keyboardPlatform());
    if (shortcuts.has(key)) throw new Error(`Two commands share the shortcut ${key}.`);
    shortcuts.add(key);
  }
  return {
    commands,
    get: (id) => byId.get(id),
    forKey: (press, platform) =>
      commands.find(
        (command) =>
          command.shortcut !== undefined && matchesShortcut(press, command.shortcut, platform),
      ),
  };
}
