// Days as text, such as "2027-01-20", without a time or a zone.
// `Temporal` would do this too, but Safari on the iPhone does not have it, and the page runs this code.
// The tests compare every result with `Temporal`.

/** A day such as 2027-01-20. Text in this form sorts by date, so `<` works. */
export type Day = string;

export const everyUnits = ["day", "week", "month", "year"] as const;
export type EveryUnit = (typeof everyUnits)[number];
export type Every = { n: number; unit: EveryUnit };

const oneDay = 86_400_000;

/** The contract knows no later day. */
export const lastDay: Day = "2199-12-31";

function toDay(time: number): Day {
  const text = new Date(time).toISOString();
  // Years before 0 and after 9999 get a sign in front, and then text no longer sorts by date.
  if (text.length !== 24) throw new RangeError("a day outside our calendar");
  return text.slice(0, 10);
}

function toTime(day: Day): number {
  const time = Date.parse(`${day}T00:00:00Z`);
  // Some engines roll 30 February over to March instead of refusing it.
  if (Number.isNaN(time) || toDay(time) !== day) throw new RangeError("not a day");
  return time;
}

export const addDays = (day: Day, days: number): Day => toDay(toTime(day) + days * oneDay);

export const daysBetween = (from: Day, to: Day): number => (toTime(to) - toTime(from)) / oneDay;

/** 1 is Monday, 7 is Sunday. */
export const weekday = (day: Day): number => new Date(toTime(day)).getUTCDay() || 7;

/** `day` plus `times` intervals, cut to the last day of a short month. */
export function addInterval(day: Day, every: Every, times = 1): Day {
  const count = every.n * times;
  if (every.unit === "day") return addDays(day, count);
  if (every.unit === "week") return addDays(day, count * 7);
  const date = new Date(toTime(day));
  const month = date.getUTCMonth() + (every.unit === "year" ? count * 12 : count);
  const longest = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return toDay(Date.UTC(date.getUTCFullYear(), month, Math.min(date.getUTCDate(), longest)));
}

/** The smallest number of intervals, 0 or more, that reaches `target` or a later day. */
export function intervalsUntil(anchor: Day, every: Every, target: Day): number {
  // No interval is longer than this, so the first guess is never too high.
  const longest = { day: 1, week: 7, month: 31, year: 366 }[every.unit] * every.n;
  let times = Math.max(0, Math.floor(daysBetween(anchor, target) / longest));
  while (addInterval(anchor, every, times) < target) times++;
  return times;
}

export const earlier = (a: Day | null, b: Day | null): Day | null => (a && b ? (a < b ? a : b) : (a ?? b));
