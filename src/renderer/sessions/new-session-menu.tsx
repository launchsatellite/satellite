import type { AgentKey } from "../../shared/bridge-contract.ts";
import { useCommands } from "../commands/commands-context.tsx";
import { AgentMenu } from "./agent-menu.tsx";
import { terminalName } from "./session-names.ts";

export function NewSessionMenu({ agent }: { agent: AgentKey }) {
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
      ]}
    />
  );
}
