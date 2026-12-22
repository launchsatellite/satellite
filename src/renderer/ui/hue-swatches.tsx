import { projectHues, type ProjectHue } from "../../shared/project-glyph.ts";

interface HueSwatchesProps {
  value: ProjectHue;
  onChange: (hue: ProjectHue) => void;
  testPrefix: string;
}

const hueNames: Record<ProjectHue, string> = {
  sky: "Sky",
  teal: "Teal",
  mint: "Mint",
  amber: "Amber",
  rose: "Rose",
  sand: "Sand",
  steel: "Steel",
};

export function HueSwatches({ value, onChange, testPrefix }: HueSwatchesProps) {
  return (
    <div role="group" aria-label="Colour" className="flex flex-wrap gap-2">
      {projectHues.map((hue) => (
        <button
          key={hue}
          type="button"
          data-hue={hue}
          data-testid={`${testPrefix}-${hue}`}
          aria-label={hueNames[hue]}
          aria-pressed={value === hue}
          onClick={() => {
            onChange(hue);
          }}
          className={`size-6 forced-color-adjust-none rounded-[6px] bg-(--tile-hue) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${value === hue ? "shadow-[0_0_0_2px_var(--raised),0_0_0_4px_var(--tile-hue)]" : ""}`}
        />
      ))}
    </div>
  );
}
