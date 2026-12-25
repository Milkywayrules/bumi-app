import { addDays, type Day, type DueDate } from "@app/contract";
import { Button, Choice, Dialog, TextField } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, lastChange } from "../api.ts";
import { useWords } from "../say.ts";
import { wayOf, useDateName } from "./date-name.ts";
import { useUndo } from "./undo.ts";
import { Trouble, useFieldError, useSave } from "../work.tsx";

const ways = ["move", "snooze", "skip"] as const;
type Way = (typeof ways)[number];

type Props = {
  homeId: string;
  today: Day;
  date: DueDate;
  /** Whether more dates follow this one. */
  repeats: boolean;
  /** Whether others live here too. */
  several: boolean;
  open: boolean;
  onClose: () => void;
};

/** What somebody does with one date that cannot go as planned. The rule and all other dates stay. */
export function ShiftDialog({ homeId, today, date, repeats, several, open, onClose }: Props) {
  const t = useTranslations("shift");
  const app = useTranslations("app");
  const required = useTranslations("fields")("required");
  const words = useWords();
  const [way, setWay] = useState<Way>("move");
  const [movedTo, setMovedTo] = useState(date.day ?? "");
  const [snoozedUntil, setSnoozedUntil] = useState(
    date.snoozedUntil && date.snoozedUntil > today ? date.snoozedUntil : addDays(today, 1),
  );
  const { busy, problem, show, run } = useSave({ onOld: onClose });
  const wrong = useFieldError(problem);
  const undoOf = useUndo(homeId);
  const nameOf = useDateName();
  const { id, version } = date;
  // Without a move an earlier estimate counts, and then the official day has to be said.
  const isOwnDay = movedTo === date.dueOn && (date.guessOn === null || date.guessOn >= date.dueOn);
  const isPaper = date.schedule.mode === "from_document";
  const closing = wayOf(date.schedule);
  const texts =
    closing !== "bill"
      ? { move: t(`move.ways.${closing}`), skip: t(`skip.ways.${closing}`) }
      : isPaper
        ? { move: t("move.onceText"), skip: t("skip.paperText") }
        : {
            move: t(repeats ? "move.text" : "move.onceText"),
            skip: t(repeats ? "skip.text" : "skip.onceText"),
          };
  const work = {
    move: () => api.changeDate(homeId, id, { version, movedTo: isOwnDay ? null : movedTo }),
    snooze: () => api.changeDate(homeId, id, { version, snoozedUntil }),
    skip: () => api.skipDate(homeId, id, { version }),
  }[way];
  const day = { move: movedTo, snooze: snoozedUntil, skip: today }[way];
  const isPast = way === "snooze" && day !== "" && day <= today;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && !busy && onClose()}
      title={t("title")}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (day === "" || isPast) return;
          if (way === "move" && movedTo === date.day) return onClose();
          void run(async () => {
            await work();
            const change = lastChange();
            await show(t(`${way}.done`, { thing: nameOf(date), day: words.day(day) }), undoOf([change]));
            onClose();
          });
        }}
        className="grid gap-5"
      >
        <Choice
          label={t("title")}
          options={ways.map((value) => ({ value, label: t(`${value}.label`) }))}
          value={way}
          onChange={setWay}
        />
        {way === "skip" ? (
          <p>{texts.skip}</p>
        ) : (
          <TextField
            key={way}
            label={t(`${way}.day`)}
            help={way === "move" ? texts.move : t(several ? "snooze.text" : "snooze.aloneText")}
            name={way}
            type="date"
            value={day}
            onValueChange={way === "move" ? setMovedTo : setSnoozedUntil}
            error={
              day === ""
                ? required
                : isPast
                  ? t("snooze.past")
                  : wrong(way === "move" ? "movedTo" : "snoozedUntil")
            }
          />
        )}
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {t(`${way}.label`)}
        </Button>
      </form>
    </Dialog>
  );
}
