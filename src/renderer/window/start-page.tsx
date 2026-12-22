import type { CommandId } from "../commands/command-registry.ts";
import { CommandRow } from "../commands/command-row.tsx";
import { CommandButton } from "../commands/commands-context.tsx";
import { ToolChecks } from "../setup/tool-check.tsx";
import type { IconName } from "../ui/icon.tsx";
import { Mosaic } from "../ui/mosaic.tsx";
import { Centred } from "./centred.tsx";

const actions: readonly { command: CommandId; icon: IconName; text: string; testId: string }[] = [
  { command: "workspace.new", icon: "plus", text: "New workspace", testId: "start-new-workspace" },
  {
    command: "palette.switcher",
    icon: "search",
    text: "Go to a workspace",
    testId: "start-switcher",
  },
  { command: "project.add", icon: "folder", text: "Add a project", testId: "start-add-repo" },
];

function FirstRepo() {
  return (
    <Centred
      hero
      title="Welcome to Satellite"
      lead="Add a project, then start an agent in it."
      below={
        <div className="mx-auto flex w-full max-w-[500px] flex-col gap-3">
          <ToolChecks quiet />
        </div>
      }
    >
      <div className="flex flex-col items-center gap-4">
        <CommandButton command="project.add" icon="folder" size="large" testId="add-first-project">
          Add a project
        </CommandButton>
        <p className="text-[13px] text-dim">Or drop its folder here</p>
      </div>
    </Centred>
  );
}

function WhereNext({ canCreate }: { canCreate: boolean }) {
  return (
    <Centred
      hero
      title="Where to next"
      lead="Start something new, or pick up where you left off."
      below={null}
    >
      <div className="mx-auto flex w-full max-w-[340px] flex-col gap-px">
        {actions
          .filter(({ command }) => canCreate || command !== "workspace.new")
          .map((action) => (
            <CommandRow
              key={action.command}
              {...action}
              className="h-10 w-full rounded-[8px] px-3 text-[15px] text-fg hover:bg-hover"
            />
          ))}
      </div>
    </Centred>
  );
}

export function StartPage({
  empty,
  canCreate,
  covered,
}: {
  empty: boolean;
  canCreate: boolean;
  covered: boolean;
}) {
  return (
    <div data-testid="start-page" className="relative isolate h-full">
      <Mosaic covered={covered} />
      <div className="h-full overflow-y-auto">
        {empty ? <FirstRepo /> : <WhereNext canCreate={canCreate} />}
      </div>
    </div>
  );
}
