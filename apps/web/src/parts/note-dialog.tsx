import type { Day } from "@app/contract";
import { Button, Choice, Dialog, TextField } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, lastChange } from "../api.ts";
import { Trouble, useFieldError, useSave } from "../work.tsx";
import { AmountField, NumberField, useAmounts } from "./amount-field.tsx";
import type { Household } from "./household.ts";
import { useUndo } from "./undo.ts";

const kinds = ["fuel", "odometer", "service"] as const;
type Kind = (typeof kinds)[number];

/** "3,5" and "3.5" are both three and a half, in either language. Undefined is no number. */
const readLitres = (typed: string): number | null | undefined => {
  const text = typed.trim().replace(",", ".");
  if (text === "") return null;
  const milli = Math.round(Number(text) * 1000);
  return milli > 0 ? milli : undefined;
};

type Props = {
  homeId: string;
  thing: { id: string; name: string };
  today: Day;
  household: Household;
  onClose: () => void;
};

/** Something that happened to a vehicle and has no date of its own. */
export function NoteDialog({ homeId, thing, today, household, onClose }: Props) {
  const t = useTranslations("vehicle");
  const app = useTranslations("app");
  const fields = useTranslations("fields");
  const { read, readWhole } = useAmounts();
  // The same id again after a lost answer, so that nothing is noted twice.
  const [clientId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<Kind>("fuel");
  const [day, setDay] = useState(today);
  const [km, setKm] = useState("");
  const [litres, setLitres] = useState("");
  const [cost, setCost] = useState("");
  const [tried, setTried] = useState(false);
  const { busy, problem, run, show } = useSave({ onOld: onClose });
  const wrong = useFieldError(problem);
  const undoOf = useUndo(homeId);

  const odometerKm = readWhole(km);
  const litreMilli = readLitres(litres);
  const dayError = day === "" ? fields("required") : day > today ? fields("date_in_future") : undefined;
  const isOdd = kind === "fuel" && litreMilli === undefined;
  const isEmpty =
    kind !== "odometer" &&
    odometerKm === null &&
    read(cost) === null &&
    (kind !== "fuel" || litreMilli === null);
  const save = () => {
    setTried(true);
    if (dayError || isOdd || isEmpty || (kind === "odometer" && odometerKm === null)) return;
    const paid = { happenedOn: day, amountIdr: read(cost), paidBy: household.myId, odometerKm };
    void run(async () => {
      await api.addEntry(homeId, {
        clientId,
        thingId: thing.id,
        content:
          kind === "odometer"
            ? { kind, happenedOn: day, odometerKm: odometerKm! }
            : kind === "fuel"
              ? { kind, ...paid, litreMilli }
              : { kind, ...paid },
      });
      const change = lastChange();
      await show(t("noted", { thing: thing.name }), undoOf([change]));
      onClose();
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t("noteTitle", { thing: thing.name })}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="grid gap-5"
      >
        <Choice
          label={t("noteKind")}
          options={kinds.map((value) => ({ value, label: t(`noteKinds.${value}`) }))}
          value={kind}
          onChange={setKind}
        />
        {kind === "service" && <p className="text-ink-quiet">{t("serviceHelp")}</p>}
        <NumberField
          label={t("noteKm")}
          help={t(kind === "odometer" ? "kmPlace" : "kmHelp")}
          name="km"
          value={km}
          onChange={setKm}
          error={
            (tried && kind === "odometer" && odometerKm === null && fields("required")) || wrong("odometerKm")
          }
        />
        {kind !== "odometer" && (
          <AmountField
            label={t("cost")}
            help={t("optional")}
            value={cost}
            onChange={setCost}
            error={wrong("amountIdr")}
          />
        )}
        {kind === "fuel" && (
          <TextField
            label={t("litres")}
            help={t("optional")}
            name="litres"
            inputMode="decimal"
            autoComplete="off"
            value={litres}
            onValueChange={setLitres}
            error={tried && isOdd ? t("litresWrong") : wrong("litreMilli")}
          />
        )}
        <TextField
          label={t("noteDay")}
          name="day"
          type="date"
          max={today}
          value={day}
          onValueChange={setDay}
          error={dayError ?? wrong("happenedOn")}
        />
        <p role="alert" className="font-semibold text-late empty:hidden">
          {tried && isEmpty && t("needsAny")}
        </p>
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {app("save")}
        </Button>
      </form>
    </Dialog>
  );
}
