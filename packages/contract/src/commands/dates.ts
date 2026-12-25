import { z } from "zod";
import { daysBetween, scheduleModes } from "../dates/index.ts";
import { limits } from "../limits.ts";
import {
  id,
  kilometres,
  localDate,
  note,
  rupiah,
  pageQuery,
  shortText,
  templateId,
  total,
  version,
} from "../values.ts";
import { entry } from "./entries.ts";
import { thingKinds } from "./things.ts";

/** One day on which somebody has to act, with what a list shows beside it. */
export const dueDate = z.object({
  id,
  thing: z.object({ id, name: shortText, kind: z.enum(thingKinds), template: templateId.nullable() }),
  schedule: z.object({
    id,
    title: shortText,
    template: templateId.nullable(),
    mode: z.enum(scheduleModes),
    expectedIdr: rupiah.nullable(),
    /** When true, "done" needs the odometer. */
    countsKm: z.boolean(),
    assigneeId: id.nullable(),
    backupId: id.nullable(),
  }),
  status: z.enum(["open", "done", "skipped"]),
  /** The day that counts, or null when we have to ask for one: moved, else the official or the likely day. */
  day: localDate.nullable(),
  /** The official day. */
  dueOn: localDate.nullable(),
  dueKm: kilometres.nullable(),
  movedTo: localDate.nullable(),
  /** When the kilometres will probably be reached. The page calls it an estimate. */
  guessOn: localDate.nullable(),
  snoozedUntil: localDate.nullable(),
  /** The date on the new paper is still missing. */
  needsDate: z.boolean(),
  /** What this bill asks for. Null means that nobody typed it in yet. */
  billedIdr: rupiah.nullable(),
  /** What was paid so far, without payments of an unknown amount, and how many of those there are. */
  paidIdr: total,
  paidUnknown: z.int().nonnegative(),
  /** Who said "Saya urus". */
  claimedBy: id.nullable(),
  settledOn: localDate.nullable(),
  settledBy: id.nullable(),
  version,
});
export type DueDate = z.infer<typeof dueDate>;

/**
 * Dates in a period, from `from` to `to`, both included. The dates of one thing are few, and so are the open
 * ones, because they are planned only about two months ahead. For both, the period may be long.
 */
export const period = pageQuery
  .extend({
    from: localDate,
    to: localDate,
    status: z.enum(["open", "done", "skipped"]).optional(),
    thingId: id.optional(),
  })
  .check(({ value, issues }) => {
    const days = daysBetween(value.from, value.to);
    if (days < 0)
      issues.push({ code: "too_small", origin: "date", minimum: 0, input: value.to, path: ["to"] });
    const isShort = value.thingId !== undefined || value.status === "open";
    if (days > limits.periodDays && !isShort)
      issues.push({ code: "too_big", origin: "date", maximum: 0, input: value.to, path: ["to"] });
  });

/** Everything that "done" does, in one step. */
export const markDone = z.strictObject({
  /** The id of the new payment. The second time, the first answer comes back. */
  clientId: id,
  version,
  settledOn: localDate,
  payment: z
    .strictObject({
      amountIdr: rupiah.nullable(),
      paidBy: id.nullable(),
      note: note.nullable().default(null),
      /** The bill stays open with the rest. */
      partial: z.boolean().default(false),
    })
    .optional(),
  /** Required when the schedule counts kilometres. */
  odometerKm: kilometres.optional(),
  /** The date on the new paper. Without it, the next date asks for one. */
  newDueOn: localDate.optional(),
});

/** Closes a date without doing it. */
export const skipDate = z.strictObject({
  version,
  odometerKm: kilometres.optional(),
  newDueOn: localDate.optional(),
});

/** After "done" and "skip": the date that was closed, the one that comes next, and the payment. */
export const settled = z.object({
  date: dueDate,
  next: dueDate.nullable(),
  entry: entry.nullable(),
});
export type Settled = z.infer<typeof settled>;

/** Changes this one date. The rule and all other dates stay. */
export const changeDate = z.strictObject({
  version,
  /** Null moves it back to its official day. */
  movedTo: localDate.nullable().optional(),
  /** No reminder before this day. Null ends the snooze. */
  snoozedUntil: localDate.nullable().optional(),
  billedIdr: rupiah.nullable().optional(),
  /** "Saya urus". Somebody can only take it for themselves, and anyone at home can take it back. */
  claimed: z.boolean().optional(),
  /** Fills in the day of a paper that was still missing. */
  newDueOn: localDate.optional(),
});
