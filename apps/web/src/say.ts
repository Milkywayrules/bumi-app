import { type Day, type DueDate, daysBetween, type Home } from "@app/contract";
import { useFormatter, useTranslations } from "use-intl";

const at = (day: Day) => new Date(`${day}T00:00:00Z`);

/** The day at that home now, which can be another one than on this phone. */
export const todayAt = (timeZone: string): Day =>
  new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(new Date());
export const todayIn = (home: Home | null): Day => todayAt(home?.timeZone ?? "Asia/Jakarta");

/** Days and money, written as people here write them. */
export function useWords() {
  const format = useFormatter();
  const t = useTranslations("when");
  const utc = { timeZone: "UTC" } as const;
  return {
    money: (amount: number) =>
      format.number(amount, {
        style: "currency",
        currency: "IDR",
        currencyDisplay: "narrowSymbol",
        maximumFractionDigits: 0,
      }),
    /** Such as "Rabu, 20 Januari". */
    day: (day: Day) => format.dateTime(at(day), { ...utc, weekday: "long", day: "numeric", month: "long" }),
    /** Such as "20 Jan 2027". */
    shortDay: (day: Day) =>
      format.dateTime(at(day), { ...utc, day: "numeric", month: "short", year: "numeric" }),
    month: (day: Day) => format.dateTime(at(day), { ...utc, month: "long" }),
    /** Such as "besok" or "telat 4 hari". */
    when: (day: Day | null, today: Day) => {
      if (day === null) return t("unknown");
      const left = daysBetween(today, day);
      if (left < 0) return t("late", { days: -left });
      if (left === 0) return t("today");
      if (left === 1) return t("tomorrow");
      return left <= 30
        ? t("soon", { days: left })
        : t("later", { day: format.dateTime(at(day), { ...utc, day: "numeric", month: "long" }) });
    },
  };
}

/** What a date asks for: what stands on the bill, else the usual amount, without what is paid already. */
export function askedFor({ billedIdr, schedule, paidIdr }: DueDate): number | null {
  const whole = billedIdr ?? schedule.expectedIdr;
  return whole === null ? null : Math.max(0, whole - paidIdr);
}

/** From here on a bill is something to do now, and before it is only good to know. */
export const soonDays = 7;

export const isLate = ({ day, status }: DueDate, today: Day) =>
  status === "open" && day !== null && day < today;

/** Reads "450.000", "Rp 450.000" and "450000". Sen at the end do not count. Null is an empty field. */
export function readAmount(typed: string): number | null {
  const digits = typed.replace(/[.,]\d{1,2}$/, "").replace(/\D/g, "");
  return digits === "" ? null : Number(digits);
}
