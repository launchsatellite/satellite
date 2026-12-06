import type { AgentKey } from "../../shared/bridge-contract.ts";
import { useCommands } from "../commands/commands-context.tsx";
import type { CentreView } from "../extensions/view-tabs.tsx";
import { visibleText } from "../../shared/visible-text.ts";
import { AgentMenu } from "./agent-menu.tsx";
import { terminalName } from "./session-names.ts";

interface NewSessionMenuProps {
  agent: AgentKey;
  views: readonly CentreView[];
  onView: (key: string) => void;
}

export function NewSessionMenu({ agent, views, onView }: NewSessionMenuProps) {
  const commands = useCommands();
  return (
    <AgentMenu
      label="More to open"
      testId="new-session-menu"
      size="small"
      agent={agent}
      onAgent={(chosen) => {
        commands.get(`agent.${chosen}`)?.run();
      }}
      last={[
        {
          icon: "terminal",
          label: terminalName,
          testId: "open-terminal",
          run: () => {
            commands.get("terminal.open")?.run();
          },
        },
        ...views.map((view) => ({
          icon: "extension" as const,
          label: visibleText(view.title),
          testId: `open-view-${view.testKey}`,
          run: () => {
            onView(view.key);
          },
        })),
      ]}
    />
  );
}
