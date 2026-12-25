import type { DueDate } from "@app/contract";
import { useTranslations } from "use-intl";

/** A bill has the name of its thing. A vehicle has several dates, so each says what it is for. */
export function useDateName() {
  const t = useTranslations("vehicle");
  return (date: Pick<DueDate, "thing"> & ({ schedule: { title: string } } | { title: string })) => {
    const { name, kind } = date.thing;
    const { title } = "schedule" in date ? date.schedule : date;
    return kind === "vehicle" ? t("dateName", { title, thing: name }) : name;
  };
}

/** Work that somebody does, such as new oil. Everything else is paid. */
export const isWork = ({ schedule }: Pick<DueDate, "schedule">) => schedule.mode === "from_completion";

/** What the button says that closes a date. */
export function useFinishLabel() {
  const paid = useTranslations("overview")("paid");
  const finish = useTranslations("vehicle")("finish");
  return (date: Pick<DueDate, "schedule">) => (isWork(date) ? finish : paid);
}
