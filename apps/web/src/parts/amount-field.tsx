import { TextField } from "@app/ui";
import { useFormatter } from "use-intl";
import { readAmount } from "../say.ts";

type Props = {
  label: string;
  help: string;
  error: string | undefined;
  /** As it was typed. */
  value: string;
  onChange: (value: string) => void;
};

/** Money. It gets its dots when the person leaves it, so that nothing jumps while they type. */
export function AmountField({ value, onChange, ...words }: Props) {
  const write = useWriteAmount();
  return (
    <TextField
      {...words}
      name="amount"
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onValueChange={onChange}
      onBlur={() => onChange(write(readAmount(value)))}
    />
  );
}

export function useWriteAmount() {
  const format = useFormatter();
  return (amount: number | null) => (amount === null ? "" : format.number(amount));
}
