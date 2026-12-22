import { curatedThemes } from "../../../shared/themes/curated-themes.ts";
import type { Command, CommandId } from "../../commands/command-registry.ts";
import type { Notify } from "../../ui/toast.tsx";

export type CommandSpec = Omit<Command, "run"> & { run: () => void | Promise<void> };

const commandFailure = "Satellite couldn't finish that. Try again.";
const keepPage = new Set<CommandId>([
  "palette.commands",
  "palette.switcher",
  "agents.show",
  "inbox.show",
  "project.agents",
  "settings.show",
  "workspace.new",
  "project.add",
  "project.remove",
  "project.pin",
  "focus.sidebar",
  "sidebar.toggle",
  "rail.toggle",
  "notifications.on",
  "notifications.off",
  "answer-cards.on",
  "answer-cards.off",
  "updates.restart",
  "updates.changes",
  "theme.system",
  "theme.light",
  "theme.dark",
  ...curatedThemes.map(({ id }) => `theme.${id}` as const),
]);

export function guarded(
  specs: readonly CommandSpec[],
  notify: Notify,
  modal: boolean,
  leavePage: () => void,
): Command[] {
  const fail = (error: unknown) => {
    console.error("A command failed", error);
    notify(commandFailure, "error");
  };
  return specs.map((spec) => ({
    ...spec,
    available: spec.available && !modal,
    run: () => {
      if (!keepPage.has(spec.id)) leavePage();
      try {
        void Promise.resolve(spec.run()).catch(fail);
      } catch (error) {
        fail(error);
      }
    },
  }));
}
