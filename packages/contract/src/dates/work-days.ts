import { addDays, weekday } from "./day.ts";
import type { Day } from "./day.ts";

/** The public holidays that we know. Weekends are always closed days. */
export type Calendar = {
  /** Years with a complete list. In any other year we are never sure. */
  years: readonly number[];
  holidays: ReadonlySet<Day>;
  /** Days of collective leave ("cuti bersama"). */
  collectiveLeave: ReadonlySet<Day>;
  /** Whether offices close on collective leave. It differs, and most rules do not say it. */
  leave: "closed" | "open" | "unknown";
};

/** What a due day on a closed day means: pay on the next working day, or on the one before. */
export type OnClosedDay = "later" | "earlier";

const maybeClosed = (day: Day, calendar: Calendar) =>
  weekday(day) > 5 ||
  calendar.holidays.has(day) ||
  (calendar.leave !== "open" && calendar.collectiveLeave.has(day));

const surelyClosed = (day: Day, calendar: Calendar) =>
  maybeClosed(day, calendar) && (calendar.leave !== "unknown" || !onlyLeave(day, calendar));

const onlyLeave = (day: Day, calendar: Calendar) =>
  calendar.collectiveLeave.has(day) && !calendar.holidays.has(day) && weekday(day) <= 5;

const known = (day: Day, calendar: Calendar) => calendar.years.includes(Number(day.slice(0, 4)));

function walk(day: Day, step: 1 | -1, closed: (day: Day) => boolean): Day {
  let at = day;
  while (closed(at)) at = addDays(at, step);
  return at;
}

/** True when offices are, or may be, closed on this day. */
export const isClosedDay = maybeClosed;

/** The last working day before this day. When we are not sure about a day, we take an earlier one. */
export const workDayBefore = (day: Day, calendar: Calendar): Day =>
  walk(addDays(day, -1), -1, (at) => maybeClosed(at, calendar));

/**
 * The last day on which this bill can be paid in time. When it is not `sure`, the day is the
 * earliest that is possible, so that nobody pays late because of us. `null` means that the rule
 * for closed days is unknown.
 */
export function lastDayToPay(
  dueOn: Day,
  onClosedDay: OnClosedDay | null,
  calendar: Calendar,
): { day: Day; sure: boolean } {
  if (onClosedDay === null)
    return { day: dueOn, sure: known(dueOn, calendar) && !maybeClosed(dueOn, calendar) };
  const step = onClosedDay === "later" ? 1 : -1;
  const strict = walk(dueOn, step, (at) => maybeClosed(at, calendar));
  const loose = walk(dueOn, step, (at) => surelyClosed(at, calendar));
  const day = strict < loose ? strict : loose;
  return { day, sure: strict === loose && known(dueOn, calendar) && known(day, calendar) };
}

/** True when it was paid after the last day that the rule allows. */
export const paidLate = (
  dueOn: Day,
  settledOn: Day,
  onClosedDay: OnClosedDay | null,
  calendar: Calendar,
): boolean => settledOn > dueOn && settledOn > lastDayToPay(dueOn, onClosedDay, calendar).day;
