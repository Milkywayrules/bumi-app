import { z } from "zod";
import { localDate, total } from "../values.ts";
import { dueDate } from "./dates.ts";

/** What needs attention in one home. A date stands in one list only. */
export const overview = z.object({
  /** The day at that home, which decides what is late. */
  today: localDate,
  /** False when a list below is cut at 200 dates. The list of dates has the rest of those with a day. */
  complete: z.boolean(),
  late: z.array(dueDate),
  /** Without a day, because we have to ask for the new paper or the odometer. */
  needsDate: z.array(dueDate),
  /** Today and the next 30 days. */
  soon: z.array(dueDate),
  /** The next one after that, so that a page without anything to do still says what comes. */
  next: dueDate.nullable(),
  /** The money of this calendar month. */
  month: z.object({
    paidIdr: total,
    /** Open dates of this month: what the bill asks for, else the usual amount. */
    openIdr: total,
    /** How many of both have no known amount, so that nobody takes a sum for the whole. */
    unknown: z.int().nonnegative(),
  }),
});
export type Overview = z.infer<typeof overview>;
