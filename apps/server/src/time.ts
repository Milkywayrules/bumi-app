import type { Day } from "@app/contract";

/** The day in a time zone, such as 2027-01-20. */
export const dayIn = (timeZone: string, at: Date): Day =>
  // Sweden writes dates as the database does.
  new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format(at);
