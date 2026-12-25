import { z } from "zod";
import { limits } from "../limits.ts";
import { id, localDate, moment, rupiah, shortText, text, version } from "../values.ts";
import { programKinds } from "./connections.ts";
import { entryKinds } from "./entries.ts";
import { thingKinds } from "./things.ts";

/** What a program can ask to delete. A proof is not among them, because a program never sees one. */
export const deletable = ["things", "schedules", "entries"] as const;

const target = z.strictObject({ type: z.enum(deletable), id, version });

/** A program asks. Nothing is deleted before a person says yes on the page. */
export const askDeletion = z.strictObject({
  /** The second time, the first request comes back. */
  clientId: id,
  targets: z.array(target).min(1).max(limits.deletionTargets),
  /** The words of the program. The page shows them as a quote. */
  reason: text.trim().min(1).max(limits.deletionReason).optional(),
});

/** `outdated`: something in it was changed or deleted in the meantime. `expired`: nobody decided in time. */
export const deletionStates = ["waiting", "confirmed", "refused", "outdated", "expired"] as const;

/** What the program gets: the address for its person. It waits, unless the program asks a second time. */
export const askedDeletion = z.object({
  id,
  status: z.enum(deletionStates),
  url: z.string(),
  expiresAt: moment,
});
export type AskedDeletion = z.infer<typeof askedDeletion>;

export const deletionItem = z.object({
  type: z.enum(deletable),
  id,
  thing: z.object({ id, name: shortText, kind: z.enum(thingKinds) }),
  /** What has to be done, of a schedule. */
  title: shortText.nullable(),
  entry: z
    .object({
      kind: z.enum(entryKinds),
      happenedOn: localDate,
      amountIdr: rupiah.nullable(),
      note: z.string().nullable(),
    })
    .nullable(),
  /** Whether a program changed it in the last 30 days, because it could give a bill a harmless name first. */
  byProgram: z.boolean(),
  /** The names that a program replaced in that time. */
  formerNames: z.array(shortText),
  /** What goes away with it. */
  schedules: z.int().nonnegative(),
  entries: z.int().nonnegative(),
  proofs: z.int().nonnegative(),
});
export type DeletionItem = z.infer<typeof deletionItem>;

export const deletionRequest = z.object({
  id,
  status: z.enum(deletionStates),
  expiresAt: moment,
  /** Null when it is the program of somebody else at home. Then only they and the owner know which one. */
  program: z.object({ personId: id, kind: z.enum(programKinds), from: z.string().nullable() }).nullable(),
  reason: z.string().nullable(),
  /** From the database, and never from the program. Empty when nobody can decide any more. */
  items: z.array(deletionItem),
});
export type DeletionRequest = z.infer<typeof deletionRequest>;
