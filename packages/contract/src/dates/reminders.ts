import { addDays, daysBetween, earlier } from "./day.ts";
import type { Day } from "./day.ts";
import { isClosedDay, workDayBefore } from "./work-days.ts";
import type { Calendar } from "./work-days.ts";

export type RemindedDate = {
  dueOn: Day | null;
  movedTo: Day | null;
  guessOn: Day | null;
  snoozedUntil: Day | null;
  /** The day when this date was added. Without any due day, we ask for one every week from then on. */
  createdOn: Day;
};

export type RemindRule = {
  /** Days from the due day. -7 is a week before it. More than 366 counts as 366. */
  remindDays: readonly number[];
  /** After the last of these days, every week until it is done. */
  thenWeekly: boolean;
  /** Also on the last working day before a due day on which offices are closed, if there are other days. */
  beforeClosedDay: boolean;
};

export const farthestReminder = 366;
const weeksBack = 9;

/** The day that counts for the person: where they moved it, or whichever comes first of date and kilometres. */
export const dayThatCounts = (date: Pick<RemindedDate, "dueOn" | "movedTo" | "guessOn">): Day | null =>
  date.movedTo ?? earlier(date.dueOn, date.guessOn);

/**
 * The days up to `today` on which this date asks for attention, oldest first. The days that a message
 * already covered are for the caller to leave out. Of the weekly ones only the last nine weeks are here.
 *
 * It is never silent for lack of a day: when the date of a new paper is missing, or the kilometres
 * cannot be turned into a day yet, it asks every week.
 */
export function reminderDays(date: RemindedDate, rule: RemindRule, today: Day, calendar: Calendar): Day[] {
  const days = new Set<Day>();
  const weeklyAfter = (day: Day) => {
    const weeks = Math.floor(daysBetween(day, today) / 7);
    for (let week = Math.max(1, weeks - weeksBack + 1); week <= weeks; week++)
      days.add(addDays(day, week * 7));
  };
  const offsets = rule.remindDays.map((offset) =>
    Math.min(Math.max(offset, -farthestReminder), farthestReminder),
  );
  const base = dayThatCounts(date);
  if (base === null) {
    weeklyAfter(date.createdOn);
  } else {
    for (const offset of offsets) days.add(addDays(base, offset));
    if (rule.beforeClosedDay && offsets.length > 0 && isClosedDay(base, calendar))
      days.add(workDayBefore(base, calendar));
    if (rule.thenWeekly) weeklyAfter(addDays(base, offsets.length > 0 ? Math.max(...offsets) : 0));
  }
  const snoozedUntil = date.snoozedUntil;
  if (snoozedUntil !== null) days.add(snoozedUntil);
  return [...days].filter((day) => day <= today && (snoozedUntil === null || day >= snoozedUntil)).toSorted();
}
