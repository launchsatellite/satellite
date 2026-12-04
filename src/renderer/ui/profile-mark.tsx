import type { ProjectHue } from "../../shared/project-glyph.ts";
import { visibleText } from "../../shared/visible-text.ts";
import { VisibleName } from "./visible-name.tsx";

interface ProfileMarkProps {
  name: string;
  hue: ProjectHue;
  testId?: string;
}

export function profileLetter(name: string): string {
  const [first] = new Intl.Segmenter().segment(visibleText(name).trim());
  return first?.segment.toLocaleUpperCase() ?? "";
}

export function ProfileMark({ name, hue, testId }: ProfileMarkProps) {
  return (
    <span
      data-testid={testId}
      data-hue={hue}
      className="inline-flex h-[18px] max-w-full min-w-0 flex-none items-center gap-[5px] rounded-[5px] border border-ctl pr-[6px] pl-[1px] text-[11px] leading-none font-semibold text-fg2"
    >
      <span
        aria-hidden="true"
        className="grid size-[14px] flex-none place-items-center rounded-[4px] bg-(--tile-ink) text-[9px] font-bold text-bg"
      >
        {profileLetter(name)}
      </span>
      <span dir="auto" className="min-w-0 truncate">
        <VisibleName text={name} />
      </span>
    </span>
  );
}
