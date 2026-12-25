import { type Day, doubtAbout, type ScheduleRule } from "@app/contract";
import { useState } from "react";
import { useTranslations } from "use-intl";

/** A day that somebody types. A new one in a strange year is asked for twice, because it hides the date for years. */
export function useNewDay(today: Day, first: Day = "", mode: ScheduleRule["mode"] = "from_document") {
  const t = useTranslations("add");
  const [day, setDay] = useState(first);
  const [doubted, setDoubted] = useState<Day | null>(null);
  const doubt = day && day !== first ? doubtAbout({ mode, anchorDate: day }, today) : null;
  return {
    day,
    setDay,
    doubt: doubt && doubted === day ? t(`doubt.${doubt}`) : undefined,
    /** False the first time for a strange day. */
    isSure: () => {
      if (!doubt || doubted === day) return true;
      setDoubted(day);
      return false;
    },
  };
}
