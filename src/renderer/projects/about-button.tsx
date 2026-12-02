import { CommandButton } from "../commands/commands-context.tsx";

export function AboutButton() {
  return (
    <CommandButton
      command="project.about"
      variant="ghost"
      size="small"
      icon="info"
      label="Project settings"
      tooltip="Project settings"
      testId="about-repo"
    />
  );
}
