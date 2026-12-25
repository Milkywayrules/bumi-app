import { type Day, dayMeans, daysBetween, type DueDate, type Locale } from "@app/contract";
import { cliMessages } from "@app/messages/cli";
import { createFormatter, createTranslator } from "use-intl/core";

/** English for a computer that speaks English, and else Indonesian, as the app. */
const locale: Locale = /^en/i.test(
  process.env["LC_ALL"] || process.env["LC_MESSAGES"] || process.env["LANG"] || "",
)
  ? "en"
  : "id";

export const words = createTranslator({ locale, messages: cliMessages[locale] });
export const t = createTranslator({ locale, messages: cliMessages[locale], namespace: "cli" });
const format = createFormatter({ locale, timeZone: "UTC" });

export const money = (amount: number | null) =>
  amount === null
    ? "?"
    : format.number(amount, {
        style: "currency",
        currency: "IDR",
        currencyDisplay: "narrowSymbol",
        maximumFractionDigits: 0,
      });
export const number = (value: number) => format.number(value);

const at = (day: Day) => new Date(`${day}T00:00:00Z`);
export const longDay = (day: Day) =>
  format.dateTime(at(day), { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** The day in that zone now. */
export const todayAt = (timeZone: string, moment = new Date()): Day =>
  new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(moment);

/** Such as "jatuh tempo besok" or "telat 4 hari". */
export function when({ day, schedule }: Pick<DueDate, "day" | "schedule">, today: Day): string {
  if (day === null) return words("when.unknown");
  const means = dayMeans(schedule);
  const left = daysBetween(today, day);
  if (left < 0) return words(`when.${means}.late`, { days: -left });
  if (left === 0) return words(`when.${means}.today`);
  if (left === 1) return words(`when.${means}.tomorrow`);
  return words(`when.${means}.soon`, { days: left });
}

/** What a date still asks for: what stands on the bill, else the usual amount, without what is paid. */
export function askedFor({ billedIdr, schedule, paidIdr }: DueDate): number | null {
  const whole = billedIdr ?? schedule.expectedIdr;
  return whole === null ? null : Math.max(0, whole - paidIdr);
}
