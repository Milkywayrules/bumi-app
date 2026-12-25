import { Field as Base } from "@base-ui/react/field";
import type { ComponentProps } from "react";
import { Icon } from "./icon.tsx";

type Props = Omit<ComponentProps<typeof Base.Control>, "className"> & {
  label: string;
  help?: string;
  /** Why the value was refused, and what to do. Screen readers hear it with the field. */
  error?: string | undefined;
};

/** One line of input with its label above. `inputMode="numeric"` brings the number keys on a phone. */
export function TextField({ label, help, error, ...input }: Props) {
  return (
    <Base.Root invalid={Boolean(error)} className="grid gap-1.5">
      <Base.Label className="font-semibold">{label}</Base.Label>
      <Base.Control
        className="min-h-12 w-full rounded-control border border-line bg-raised px-3.5 text-ink data-disabled:opacity-50 data-invalid:border-2 data-invalid:border-late"
        // Without a last day, a browser lets people type a year of six digits, which is no date for us.
        {...(input.type === "date" && { max: "9999-12-31" })}
        {...input}
      />
      {help && <Base.Description className="text-ink-quiet">{help}</Base.Description>}
      <Base.Error match={Boolean(error)} className="flex items-start gap-1.5 font-semibold text-late">
        <Icon name="alert" className="mt-0.5 size-[1.1em]" />
        {error}
      </Base.Error>
    </Base.Root>
  );
}
