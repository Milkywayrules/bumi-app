import { dayMeans, type DueDate, type Schedule, type Thing } from "@app/contract";
import { useTranslations } from "use-intl";

/** A vehicle and an appliance have several dates, each with its own rule. A bill has one. */
export const hasRules = ({ kind }: Pick<Thing, "kind">) => kind === "vehicle" || kind === "appliance";

/** A bill has the name of its thing. Where there are several dates, each says what it is for. */
export function useDateName() {
  const t = useTranslations("vehicle");
  return (date: Pick<DueDate, "thing"> & ({ schedule: { title: string } } | { title: string })) => {
    const { name } = date.thing;
    const { title } = "schedule" in date ? date.schedule : date;
    return hasRules(date.thing) ? t("dateName", { title, thing: name }) : name;
  };
}

/** How somebody closes a date: they pay a bill, do some work, buy it again, or let a warranty end. */
export type Way = "bill" | "work" | "purchase" | "ends";
export const wayOf = (schedule: Pick<Schedule, "template"> & Pick<DueDate["schedule"], "mode">): Way => {
  if (schedule.mode === "from_completion") return "work";
  return ({ due: "bill", runsOut: "purchase", ends: "ends" } as const)[dayMeans(schedule)];
};

/** What the button says that closes a date. */
export function useFinishLabel() {
  const t = useTranslations("pay.finish");
  return ({ schedule }: Pick<DueDate, "schedule">) => t(wayOf(schedule));
}
