import { addDays, daysBetween, lastDay } from "./day.ts";
import type { Day } from "./day.ts";

const lastFew = 5;
const longestGap = 730;
const longestGuess = 3650;

/**
 * The usual number of days between the last five purchases, or null when there are fewer than two days.
 * It is the middle gap, so one long holiday does not spoil it.
 */
export function usualGap(purchases: readonly Day[]): number | null {
  const days = [...new Set(purchases)].toSorted().slice(-lastFew);
  const gaps = days.slice(1).map((day, index) => daysBetween(days[index]!, day));
  if (gaps.length === 0) return null;
  gaps.sort((a, b) => a - b);
  const middle = (gaps[Math.floor((gaps.length - 1) / 2)]! + gaps[Math.floor(gaps.length / 2)]!) / 2;
  return Math.min(Math.max(1, Math.round(middle)), longestGap);
}

/**
 * The day when the odometer will probably show `dueKm`, at the speed of the last five readings. When a reading
 * has reached it already, it is the day of the first one that did, so give all readings and not only the last.
 * Null means that we cannot say.
 */
export function guessDay(dueKm: number, readings: readonly { day: Day; km: number }[]): Day | null {
  const sorted = readings.toSorted((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.km - b.km));
  // A lower number than before means a new odometer.
  const restart = sorted.findLastIndex((reading, index) => index > 0 && reading.km < sorted[index - 1]!.km);
  const current = sorted.slice(Math.max(0, restart));
  const reached = current.find((reading) => reading.km >= dueKm);
  if (reached) return reached.day;
  const recent = current.slice(-lastFew);
  const first = recent.at(0);
  const last = recent.at(-1);
  if (!first || !last || first.day === last.day || first.km === last.km) return null;
  const perDay = (last.km - first.km) / daysBetween(first.day, last.day);
  const wait = Math.floor((dueKm - last.km) / perDay);
  if (wait > longestGuess) return null;
  const guess = addDays(last.day, wait);
  return guess > lastDay ? null : guess;
}
