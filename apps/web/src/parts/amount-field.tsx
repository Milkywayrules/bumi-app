import { TextField } from "@app/ui";
import type { Locale } from "@app/contract";
import { useFormatter, useLocale } from "use-intl";
import { readAmount } from "../say.ts";

type Props = {
  label: string;
  help?: string;
  error: string | undefined;
  /** As it was typed. */
  value: string;
  onChange: (value: string) => void;
  name?: string;
};

/** Money or kilometres. It gets its dots when the person leaves it, so that nothing jumps while they type. */
export function AmountField({ value, onChange, name = "amount", ...words }: Props) {
  const { read, write } = useAmounts();
  return (
    <TextField
      {...words}
      name={name}
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onValueChange={onChange}
      onBlur={() => onChange(write(read(value)))}
    />
  );
}

/** Reads and writes an amount as people do in the language that the page shows. */
export function useAmounts() {
  const format = useFormatter();
  const locale = useLocale() as Locale;
  return {
    read: (typed: string) => readAmount(typed, locale),
    write: (amount: number | null) => (amount === null ? "" : format.number(amount)),
  };
}
