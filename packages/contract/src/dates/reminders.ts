import { addDays, earlier } from "./day.ts";
import type { Day } from "./day.ts";
import { isClosedDay, workDayBefore } from "./work-days.ts";
import type { Calendar } from "./work-days.ts";

export type RemindedDate = {
  dueOn: Day | null;
  movedTo: Day | null;
  guessOn: Day | null;
  snoozedUntil: Day | null;
  /** The day since which we wait for the date of a new paper, or null when we don't. */
  askedSince: Day | null;
};

export type RemindRule = {
  /** Days from the due day. -7 is a week before it. */
  remindDays: readonly number[];
  /** After the last of these days, every week until it is done. */
  thenWeekly: boolean;
  /** Also on the last working day before a due day on which offices are closed. */
  beforeClosedDay: boolean;
};

/** The day that counts for the person: where they moved it, or whichever comes first of date and kilometres. */
export const dayThatCounts = (date: Pick<RemindedDate, "dueOn" | "movedTo" | "guessOn">): Day | null =>
  date.movedTo ?? earlier(date.dueOn, date.guessOn);

/**
 * All days up to `today` on which this date asks for attention, oldest first. The days that a message
 * already covered are for the caller to leave out.
 */
export function reminderDays(date: RemindedDate, rule: RemindRule, today: Day, calendar: Calendar): Day[] {
  const days = new Set<Day>();
  const weeklyAfter = (day: Day) => {
    for (let next = addDays(day, 7); next <= today; next = addDays(next, 7)) days.add(next);
  };
  const base = dayThatCounts(date);
  if (date.askedSince !== null) {
    weeklyAfter(date.askedSince);
  } else if (base !== null) {
    for (const offset of rule.remindDays) days.add(addDays(base, offset));
    if (rule.beforeClosedDay && isClosedDay(base, calendar)) days.add(workDayBefore(base, calendar));
    if (rule.thenWeekly)
      weeklyAfter(addDays(base, rule.remindDays.length > 0 ? Math.max(...rule.remindDays) : 0));
  }
  const snoozedUntil = date.snoozedUntil;
  if (snoozedUntil !== null) days.add(snoozedUntil);
  return [...days].filter((day) => day <= today && (snoozedUntil === null || day >= snoozedUntil)).toSorted();
}
