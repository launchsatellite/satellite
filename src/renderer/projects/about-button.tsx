import { CommandButton } from "../commands/commands-context.tsx";

export function AboutButton() {
  return (
    <CommandButton
      command="project.about"
      variant="ghost"
      size="small"
      icon="info"
      label="About this repo"
      tooltip="About this repo"
      testId="about-repo"
    />
  );
}
