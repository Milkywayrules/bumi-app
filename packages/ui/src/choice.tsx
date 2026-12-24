import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useId } from "react";

type Props<Value extends string> = {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
};

/** A few short options, one of them chosen. In a narrow place the row slides sideways. */
export function Choice<Value extends string>({ label, options, value, onChange }: Props<Value>) {
  const id = useId();
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(next) => onChange(next as Value)}
      className="-m-1.5 flex gap-2 overflow-x-auto overflow-y-hidden p-1.5 [scrollbar-width:none]"
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          aria-labelledby={`${id}-${option.value}`}
          className="flex min-h-11 shrink-0 cursor-pointer items-center rounded-control bg-raised px-4 font-semibold hover:bg-sunken data-checked:bg-action data-checked:text-on-action"
        >
          <span id={`${id}-${option.value}`}>{option.label}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
