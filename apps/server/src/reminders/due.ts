import {
  calendar,
  type Day,
  dayThatCounts,
  reminderDays,
  type ScheduleMode,
  templateOn,
} from "@app/contract";
import { and, eq, inArray, isNotNull, isNull, not, or, sql } from "drizzle-orm";
import type { Db } from "../db/as-person.ts";
import {
  deliveries,
  deliveryItems,
  households,
  memberships,
  occurrences,
  schedules,
  things,
} from "../db/tables.ts";
import { dayIn } from "../time.ts";

/** Whether they live in that home now, did not mute it, and it is not closing. */
export const atHome = (personId: string) =>
  and(
    isNull(households.deletedAt),
    eq(memberships.personId, personId),
    isNotNull(memberships.approvedAt),
    isNull(memberships.leftAt),
    eq(memberships.muted, false),
  );

/** Something that asks for attention, with the reminder days that no message covered yet. */
export type Due = {
  dateId: string;
  day: Day | null;
  title: string;
  mode: ScheduleMode;
  template: string | null;
  thing: string;
  home: string;
  /** Of the personal space. Outside the app nobody may read its name. */
  personal: boolean;
  remindOn: Day[];
};

// Nobody reads more in one message, and the next one goes on with the rest.
const mostAtOnce = 200;
const mostDates = 5000;

const theDay = sql<Day | null>`coalesce(${occurrences.movedTo}, least(${occurrences.dueOn}, ${occurrences.guessOn}))`;

/** Whether the named person can still hear of it. Otherwise it would reach nobody. */
const hears = (person: typeof occurrences.claimedBy | typeof schedules.assigneeId) =>
  sql`exists (select from app.membership m where m.household_id = ${occurrences.householdId}
    and m.person_id = ${person} and m.approved_at is not null and m.left_at is null and not m.muted)`;

/**
 * What this person has to know today on this channel: first what they can still do in time, then what is late,
 * the newest first, so that old things never hide the bill of today. Null is the app itself.
 *
 * The person in charge is told. When somebody else said "Saya urus", only they are. The backup hears it
 * from two days before. Without anybody in charge, everybody at home does. Whoever left or muted the home
 * counts as nobody.
 */
export async function dueFor(db: Db, personId: string, channelId: string | null, today: Day): Promise<Due[]> {
  const theirs = or(
    eq(occurrences.claimedBy, personId),
    and(
      not(hears(occurrences.claimedBy)),
      or(
        not(hears(schedules.assigneeId)),
        eq(schedules.assigneeId, personId),
        and(eq(schedules.backupId, personId), sql`${theDay} <= ${today}::date + 2`),
      ),
    ),
  );
  const rows = await db
    .select({ date: occurrences, schedule: schedules, thing: things.name, home: households })
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .innerJoin(things, eq(things.id, schedules.thingId))
    .innerJoin(households, eq(households.id, occurrences.householdId))
    .innerJoin(memberships, eq(memberships.householdId, households.id))
    .where(
      and(
        eq(occurrences.status, "open"),
        isNull(schedules.deletedAt),
        isNull(things.deletedAt),
        isNull(things.archivedAt),
        atHome(personId),
        theirs,
        // No reminder is earlier than the first of its days, or than the long holiday before it.
        sql`(${theDay} is null or ${occurrences.snoozedUntil} <= ${today}::date
          or ${theDay} + least(-15, (select min(offs) from unnest(${schedules.remindDays}) offs)) <= ${today}::date)`,
      ),
    )
    .orderBy(sql`${theDay} desc nulls first`)
    .limit(mostDates);
  if (rows.length === 0) return [];

  const covered = await db
    .select({ dateId: deliveryItems.occurrenceId, remindOn: deliveryItems.remindOn })
    .from(deliveryItems)
    .innerJoin(deliveries, eq(deliveries.id, deliveryItems.deliveryId))
    .where(
      and(
        eq(deliveries.personId, personId),
        channelId === null ? isNull(deliveries.channelId) : eq(deliveries.channelId, channelId),
        eq(deliveries.status, "sent"),
        inArray(
          deliveryItems.occurrenceId,
          rows.map(({ date }) => date.id),
        ),
      ),
    );
  const told = new Set(covered.map(({ dateId, remindOn }) => `${dateId} ${remindOn}`));

  return rows
    .map(({ date, schedule, thing, home }) => {
      const template = schedule.template === null ? undefined : templateOn(schedule.template, today);
      const rule = { ...schedule, beforeClosedDay: template?.beforeClosedDay ?? false };
      const createdOn = dayIn(home.timeZone, date.createdAt);
      return {
        dateId: date.id,
        day: dayThatCounts(date),
        title: schedule.title,
        mode: schedule.mode,
        template: schedule.template,
        thing,
        home: home.name,
        personal: home.personalOf !== null,
        remindOn: reminderDays({ ...date, createdOn }, rule, today, calendar).filter(
          (remindOn) => !told.has(`${date.id} ${remindOn}`),
        ),
      };
    })
    .filter(({ remindOn }) => remindOn.length > 0)
    .toSorted((a, b) => inOrder(a.day, b.day, today))
    .slice(0, mostAtOnce);
}

/** What can still be done in time, then what has no day, then what is late with the newest first. */
export function inOrder(a: Day | null, b: Day | null, today: Day): number {
  const [first, second] = [turnOf(a, today), turnOf(b, today)];
  if (first !== second) return first - second;
  return (a ?? "").localeCompare(b ?? "") * (first === 2 ? -1 : 1);
}
const turnOf = (day: Day | null, today: Day) => (day === null ? 1 : day >= today ? 0 : 2);

/** Remembers what a message covered, so that the next one says something new. */
export async function cover(db: Db, deliveryId: string, due: Due[]): Promise<void> {
  const items = due.flatMap(({ dateId, remindOn }) =>
    remindOn.map((day) => ({ deliveryId, occurrenceId: dateId, remindOn: day })),
  );
  if (items.length > 0) await db.insert(deliveryItems).values(items).onConflictDoNothing();
}

/** Whether the person may still read everything that a message covered. */
export async function stillAtHome(db: Db, deliveryId: string, personId: string): Promise<boolean> {
  const homes = await db
    .selectDistinct({ id: occurrences.householdId, now: memberships.personId })
    .from(deliveryItems)
    .innerJoin(occurrences, eq(occurrences.id, deliveryItems.occurrenceId))
    .innerJoin(households, eq(households.id, occurrences.householdId))
    .leftJoin(memberships, and(eq(memberships.householdId, households.id), atHome(personId)))
    .where(eq(deliveryItems.deliveryId, deliveryId));
  return homes.every(({ now }) => now !== null);
}
