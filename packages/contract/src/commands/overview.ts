import { z } from "zod";
import { localDate, rupiah } from "../values.ts";
import { dueDate } from "./dates.ts";

/** What needs attention in one home. A date stands in one list only. */
export const overview = z.object({
  /** The day at that home, which decides what is late. */
  today: localDate,
  late: z.array(dueDate),
  /** Without a day, because we have to ask for the new paper or the odometer. */
  needsDate: z.array(dueDate),
  /** Today and the next 30 days. */
  soon: z.array(dueDate),
  /** The next one after that, so that a page without anything to do still says what comes. */
  next: dueDate.nullable(),
  /** The money of this calendar month. */
  month: z.object({
    paidIdr: rupiah,
    /** Open dates of this month: what the bill asks for, else the usual amount. */
    openIdr: rupiah,
    /** How many of both have no known amount, so that nobody takes a sum for the whole. */
    unknown: z.int().nonnegative(),
  }),
});
export type Overview = z.infer<typeof overview>;
