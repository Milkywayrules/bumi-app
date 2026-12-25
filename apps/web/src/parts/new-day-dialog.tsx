import type { Day, DueDate } from "@app/contract";
import { Button, Dialog, TextField } from "@app/ui";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { api, lastChange } from "../api.ts";
import { useWords } from "../say.ts";
import { Trouble, useFieldError, useSave } from "../work.tsx";
import { useDateName } from "./date-name.ts";
import { useNewDay } from "./new-day.ts";
import { useUndo } from "./undo.ts";

/** The day on a new paper, for somebody who marked the old one as done before the new one was there. */
export function NewDayDialog({
  homeId,
  today,
  date,
  onClose,
}: {
  homeId: string;
  today: Day;
  date: DueDate;
  onClose: () => void;
}) {
  const t = useTranslations("pay");
  const app = useTranslations("app");
  const required = useTranslations("fields")("required");
  const words = useWords();
  const thing = useDateName()(date);
  const { day, setDay, doubt, isSure } = useNewDay(today);
  const [tried, setTried] = useState(false);
  const { busy, problem, run, show } = useSave({ onOld: onClose });
  const wrong = useFieldError(problem);
  const undoOf = useUndo(homeId);
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t("fillDueTitle", { thing })}
      closeLabel={app("close")}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (day === "" || !isSure()) return;
          void run(async () => {
            await api.changeDate(homeId, date.id, { version: date.version, newDueOn: day });
            const change = lastChange();
            await show(t("fillDueDone", { thing, day: words.day(day) }), undoOf([change]));
            onClose();
          });
        }}
        className="grid gap-5"
      >
        <TextField
          label={t("newDue")}
          name="new-due"
          type="date"
          value={day}
          onValueChange={setDay}
          error={tried && day === "" ? required : (doubt ?? wrong("newDueOn"))}
        />
        <Trouble problem={problem} />
        <Button type="submit" wide disabled={busy}>
          {app("save")}
        </Button>
      </form>
    </Dialog>
  );
}
