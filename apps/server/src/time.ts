import type { Day } from "@app/contract";

/** The day in a time zone, such as 2027-01-20. */
export const dayIn = (timeZone: string, at: Date): Day =>
  // Sweden writes dates as the database does.
  new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(at);

/** The time in a time zone, such as 07:00:00. */
export const timeIn = (timeZone: string, at: Date): string =>
  new Intl.DateTimeFormat("sv-SE", { timeZone, timeStyle: "medium" }).format(at);
