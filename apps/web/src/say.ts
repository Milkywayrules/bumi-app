import {
  addDays,
  type Day,
  dayMeans,
  type DueDate,
  daysBetween,
  type Home,
  type Locale,
  type Message,
} from "@app/contract";
import { useFormatter, useTranslations } from "use-intl";

const at = (day: Day) => new Date(`${day}T00:00:00Z`);

/** The day at that home now, which can be another one than on this phone. */
export const todayAt = (timeZone: string, moment = new Date()): Day =>
  new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(moment);
export const todayIn = (home: Home | null | undefined): Day => todayAt(home?.timeZone ?? homeZone());

/** Somebody can type anything into an address or a date, and no part of the page expects an impossible day. */
export function isDay(value: unknown): value is Day {
  if (typeof value !== "string" || !/^2[01]\d\d-\d\d-\d\d$/.test(value)) return false;
  try {
    return addDays(value, 0) === value;
  } catch {
    return false;
  }
}

/** Null when the phone does not say it. Some report "Etc/Unknown", and some hide it behind UTC. */
export function phoneZone(): string | null {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return ["UTC", "Etc/UTC", "Etc/Unknown"].includes(zone) ? null : zone;
}
/** Where a new home probably is. Outside Indonesia most homes are still in the west of it. */
export function homeZone(): Home["timeZone"] {
  const zone = phoneZone();
  if (zone === "Asia/Makassar" || zone === "Asia/Ujung_Pandang") return "Asia/Makassar";
  return zone === "Asia/Jayapura" ? "Asia/Jayapura" : "Asia/Jakarta";
}

const utc = { timeZone: "UTC" } as const;
/** The year only when it is not this one. */
const year = (day: Day) =>
  Number(day.slice(0, 4)) === new Date().getFullYear() ? {} : ({ year: "numeric" } as const);

/** Days and money, written as people here write them. */
export function useWords() {
  const format = useFormatter();
  const t = useTranslations("when");
  return {
    money: (amount: number) =>
      format.number(amount, {
        style: "currency",
        currency: "IDR",
        currencyDisplay: "narrowSymbol",
        maximumFractionDigits: 0,
      }),
    /** Such as "Rabu, 20 Januari". */
    day: (day: Day) =>
      format.dateTime(at(day), { ...utc, weekday: "long", day: "numeric", month: "long", ...year(day) }),
    /** Such as "20 Jan 2027". */
    shortDay: (day: Day) =>
      format.dateTime(at(day), { ...utc, day: "numeric", month: "short", year: "numeric" }),
    month: (day: Day) => format.dateTime(at(day), { ...utc, month: "long" }),
    /** Such as "jatuh tempo besok", "telat 4 hari" or "kira-kira habis besok". */
    when: (date: SomeDate, today: Day) => {
      const { day } = date;
      if (day === null) return t("unknown");
      const means = meaningOf(date);
      const left = daysBetween(today, day);
      if (left < 0) return t(`${means}.late`, { days: -left });
      if (left === 0) return t(`${means}.today`);
      if (left === 1) return t(`${means}.tomorrow`);
      return left <= 30
        ? t(`${means}.soon`, { days: left })
        : t(`${means}.later`, {
            day: format.dateTime(at(day), { ...utc, day: "numeric", month: "long", ...year(day) }),
          });
    },
  };
}

/** A date with its schedule, or one in an old reminder, which has only the parts that say what it means. */
type SomeDate = Pick<DueDate, "day"> &
  (Pick<DueDate, "schedule"> | Pick<Message["dates"][number], "mode" | "template">);
const meaningOf = (date: SomeDate) => dayMeans("schedule" in date ? date.schedule : date);

/** What a date asks for: what stands on the bill, else the usual amount, without what is paid already. */
export function askedFor({ billedIdr, schedule, paidIdr }: DueDate): number | null {
  const whole = billedIdr ?? schedule.expectedIdr;
  return whole === null ? null : Math.max(0, whole - paidIdr);
}

/** From here on a bill is something to do now, and before it is only good to know. */
export const soonDays = 7;

export const isOver = ({ day, status }: Pick<DueDate, "day" | "status">, today: Day) =>
  status === "open" && day !== null && day < today;
/** Waits for somebody today. What ran out or ended can wait behind it. */
export const isUrgent = (date: SomeDate, today: Day) =>
  date.day !== null && date.day <= today && meaningOf(date) === "due";
/** Nobody is late because a warranty ended or a token ran out. */
export const isLate = (date: SomeDate & Pick<DueDate, "status">, today: Day) =>
  isOver(date, today) && meaningOf(date) === "due";

/**
 * Kilometres or months. An odometer can show a tenth, and it does not count: "12.345,6" and "12345.6" are 12,345.
 * As with an amount, "109.00" is "109.000" with one zero just deleted, so that stays 10,900.
 */
export function readWhole(typed: string, locale: Locale): number | null {
  const tenth =
    locale === "id" ? /^([\d.]*),\d{1,2}$|^(\d{4,})\.\d{1,2}$/ : /^([\d,]*)\.\d{1,2}$|^(\d{4,}),\d{1,2}$/;
  const digits = typed.trim().replace(tenth, "$1$2").replace(/\D/g, "");
  return digits === "" ? null : Number(digits);
}

/**
 * Reads "450.000", "Rp 450.000" and "450000". Null is an empty field. Two digits behind the decimal sign of
 * the language are sen, and they do not count. The other sign only groups, so "4.500.00", with one zero just
 * deleted, stays 450.000.
 */
export function readAmount(typed: string, locale: Locale): number | null {
  const sen = locale === "id" ? /^[^,]*(,\d\d)$/ : /^[^.]*(\.\d\d)$/;
  const digits = typed
    .trim()
    .replace(sen, (all, end: string) => all.slice(0, -end.length))
    .replace(/\D/g, "");
  return digits === "" ? null : Number(digits);
}
