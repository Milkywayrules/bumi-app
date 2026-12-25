import { type Day, doubtAbout } from "@app/contract";
import { useState } from "react";
import { useTranslations } from "use-intl";

/** The day on a new paper. One in a strange year is asked for twice, because it hides the paper for years. */
export function useNewDay(today: Day) {
  const t = useTranslations("add");
  const [day, setDay] = useState<Day>("");
  const [doubted, setDoubted] = useState<Day | null>(null);
  const doubt = day ? doubtAbout({ mode: "from_document", anchorDate: day }, today) : null;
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
