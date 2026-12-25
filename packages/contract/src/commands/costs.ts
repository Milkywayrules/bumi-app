import { z } from "zod";
import { daysBetween } from "../dates/index.ts";
import { id, localDate, shortText, total } from "../values.ts";

/** What was paid from one day to another, both included, for each month or for each thing. */
export const costsQuery = z
  .strictObject({ by: z.enum(["month", "thing"]).default("month"), from: localDate, to: localDate })
  .check(({ value, issues }) => {
    if (daysBetween(value.from, value.to) < 0)
      issues.push({ code: "too_small", origin: "date", minimum: 0, input: value.to, path: ["to"] });
  });

export const costs = z.object({
  /** Months without a payment are left out. Things come with the most expensive first. */
  items: z.array(
    z.object({
      /** Such as 2027-01, or null when the sums are by thing. */
      month: z.string().nullable(),
      thing: z.object({ id, name: shortText }).nullable(),
      paidIdr: total,
      /** How many payments have no known amount, so that nobody takes a sum for the whole. */
      unknown: z.int().nonnegative(),
    }),
  ),
});
export type Costs = z.infer<typeof costs>;
