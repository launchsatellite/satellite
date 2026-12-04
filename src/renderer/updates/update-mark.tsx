import { CommandButton } from "../commands/commands-context.tsx";
import { StatusPixel } from "../ui/status-pixel.tsx";

export function UpdateMark({ version }: { version: string }) {
  const words = `Satellite ${version} is ready. Restart to update.`;
  return (
    <span className="relative flex flex-none">
      <CommandButton
        command="updates.restart"
        variant="ghost"
        size="small"
        icon="update"
        label={words}
        tooltip={words}
        testId="update-mark"
      />
      <span className="pointer-events-none absolute top-[2px] right-[2px] flex">
        <StatusPixel state="ready" size={6} />
      </span>
    </span>
  );
}
