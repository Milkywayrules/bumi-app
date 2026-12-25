import { type Day, type EveryUnit, limits, localDate } from "@app/contract";
import { InvalidArgumentError } from "commander";
import { t } from "./words.ts";

// What somebody types behind an option. Commander then says which option was wrong.
const units: Record<string, EveryUnit> = { d: "day", w: "week", m: "month", y: "year" };

export function every(typed: string): { everyN: number; everyUnit: EveryUnit } {
  const [, n, unit] = /^(\d{1,3})\s*([dwmy])$/i.exec(typed.trim()) ?? [];
  if (!n || !unit || Number(n) === 0) throw new InvalidArgumentError(t("wrongEvery"));
  return { everyN: Number(n), everyUnit: units[unit.toLowerCase()]! };
}

/** Only digits, because "350.000" is one amount in Indonesian and another one in English. */
export function whole(typed: string): number {
  if (!/^\d{1,12}$/.test(typed.trim())) throw new InvalidArgumentError(t("wrongNumber"));
  return Number(typed);
}

/** 3.5 litres are 3500. */
export function milli(typed: string): number {
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(typed.trim())) throw new InvalidArgumentError(t("wrongNumber"));
  return Math.min(Math.round(Number(typed) * 1000), limits.quantityMilli);
}

export function day(typed: string): Day {
  const read = localDate.safeParse(typed.trim());
  if (!read.success) throw new InvalidArgumentError(t("wrongDay"));
  return read.data;
}
