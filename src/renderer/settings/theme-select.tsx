import type { ThemeChoice } from "../../shared/bridge-contract.ts";
import { curatedThemes } from "../../shared/themes/curated-themes.ts";
import { Select } from "../ui/select.tsx";

const themes: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  ...curatedThemes.map(({ id, name }) => ({ value: id, label: name })),
];

export function ThemeSelect({
  theme,
  onTheme,
}: {
  theme: ThemeChoice;
  onTheme: (theme: ThemeChoice) => void;
}) {
  return (
    <Select
      label="Theme"
      testId="settings-theme"
      value={theme}
      options={themes}
      onChange={onTheme}
      className="min-w-[160px]"
    />
  );
}
