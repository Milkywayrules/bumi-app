import { z } from "zod";
import { homeTimeZone, id, moment, shortText, version } from "../values.ts";

export const roles = ["owner", "member"] as const;

export const home = z.object({
  id,
  /** The place for things that only this person sees. It has no name of its own. */
  personal: z.boolean(),
  name: shortText,
  timeZone: homeTimeZone,
  /** What the person who asks is here. */
  role: z.enum(roles),
  /** They get no reminders from this home. */
  muted: z.boolean(),
  version,
  /** The home is closing: until this moment it can be read and not changed. */
  erasedOn: moment.nullable(),
});
export type Home = z.infer<typeof home>;

export const addHome = z.strictObject({ name: shortText, timeZone: homeTimeZone });
export const changeHome = z.strictObject({
  version,
  name: shortText.optional(),
  timeZone: homeTimeZone.optional(),
});

/** Also people who left, because their name stands on old payments. */
export const member = z.object({
  personId: id,
  /** Null when the person erased their account. */
  name: shortText.nullable(),
  role: z.enum(roles),
  state: z.enum(["waiting", "at_home", "left"]),
});
export type Member = z.infer<typeof member>;
