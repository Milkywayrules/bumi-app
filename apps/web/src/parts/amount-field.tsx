import { TextField } from "@app/ui";
import type { Locale } from "@app/contract";
import { useFormatter, useLocale } from "use-intl";
import { readAmount, readWhole } from "../say.ts";

type Props = {
  label: string;
  help?: string;
  error: string | undefined;
  /** As it was typed. */
  value: string;
  onChange: (value: string) => void;
};

/** Money. It gets its dots when the person leaves it, so that nothing jumps while they type. */
export function AmountField(props: Props) {
  const { read } = useAmounts();
  return <Digits {...props} name="amount" read={read} />;
}

/** Kilometres or months. An odometer can show a tenth, which does not count. */
export const NumberField = (props: Props & { name: string }) => (
  <Digits {...props} read={useAmounts().readWhole} />
);

function Digits({
  value,
  onChange,
  read,
  ...words
}: Props & { name: string; read: (typed: string) => number | null }) {
  const { write } = useAmounts();
  return (
    <TextField
      {...words}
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
    readWhole: (typed: string) => readWhole(typed, locale),
    write: (amount: number | null) => (amount === null ? "" : format.number(amount)),
  };
}
