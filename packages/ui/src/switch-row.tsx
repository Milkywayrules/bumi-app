import { Switch } from "@base-ui/react/switch";
import { useId } from "react";

type Props = {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
};

/** A setting that is on or off, and changes at once. The whole row can be pressed. */
export function SwitchRow({ label, detail, checked, onChange, disabled = false }: Props) {
  const id = useId();
  return (
    <label className="flex min-h-12 cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 py-3 has-data-disabled:cursor-default has-data-disabled:opacity-50">
      <span className="grid flex-1 basis-40">
        <span id={`${id}-label`} className="font-semibold">
          {label}
        </span>
        {detail && (
          <span id={`${id}-detail`} className="text-ink-quiet">
            {detail}
          </span>
        )}
      </span>
      <Switch.Root
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={detail && `${id}-detail`}
        className="flex h-8 w-14 shrink-0 cursor-[inherit] items-center rounded-full bg-line p-1 transition-colors duration-150 data-checked:bg-done"
      >
        <Switch.Thumb className="size-6 rounded-full bg-paper transition-transform duration-150 data-checked:translate-x-6" />
      </Switch.Root>
    </label>
  );
}
