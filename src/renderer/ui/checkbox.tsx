import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { Icon } from "./icon.tsx";

interface CheckboxProps {
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  testId: string;
}

export function Checkbox({ checked, onChange, disabled = false, testId }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      data-testid={testId}
      className="flex size-4 flex-none items-center justify-center rounded-[4px] border border-ctl bg-bg text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-[checked]:border-accent data-[checked]:bg-accent data-[disabled]:opacity-[0.38]"
    >
      <CheckboxPrimitive.Indicator className="flex">
        <Icon name="check" size={12} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
