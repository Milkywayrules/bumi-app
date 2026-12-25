import { z } from "zod";
import { homeTimeZone, id, moment, text } from "../values.ts";

/** What a program is: our own command line tool, or an app with an AI. */
export const programKinds = ["cli", "mcp"] as const;

/** A program that somebody let into one home. */
export const connection = z.object({
  id,
  homeId: id,
  /** Whose program it is. An owner also sees those of others at home. */
  personId: id,
  kind: z.enum(programKinds),
  /** What the program calls itself. Nobody checked it. Empty for our own tool. */
  name: z.string(),
  canWrite: z.boolean(),
  since: moment,
  /** Null until it was used. */
  usedAt: moment.nullable(),
});
export type Connection = z.infer<typeof connection>;

/** The words after the question mark that the program sent the person with, as the server signed them. */
const request = text.min(1).max(4000);

export const allowProgram = z.strictObject({ request, homeId: id, canWrite: z.boolean() });
export const refuseProgram = z.strictObject({ request });
/** Where the browser goes next, back to the program. */
export const backToProgram = z.object({ url: z.string() });

/** What a program learns about itself. */
export const thisConnection = z.object({
  id,
  canWrite: z.boolean(),
  person: z.object({ id, name: z.string().nullable() }),
  home: z.object({ id, name: z.string(), personal: z.boolean(), timeZone: homeTimeZone }),
});
export type ThisConnection = z.infer<typeof thisConnection>;
