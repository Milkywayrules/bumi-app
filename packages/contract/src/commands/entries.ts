import { z } from "zod";
import { limits } from "../limits.ts";
import { id, kilometres, localDate, moment, note, pageQuery, rupiah, version } from "../values.ts";
import { file } from "./files.ts";

export const entryKinds = ["payment", "fuel", "service", "odometer", "note"] as const;

// 1.5 litres is 1500, so that nothing is lost by rounding.
const quantityMilli = z.int().positive().max(limits.quantityMilli);

const paid = {
  amountIdr: rupiah.nullable().default(null),
  paidBy: id.nullable().default(null),
};
const always = { happenedOn: localDate, note: note.nullable().default(null) };

/** What each kind of entry holds. The server also reads a changed entry with this before it saves it. */
export const entryContent = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("payment"),
    ...always,
    ...paid,
    /** For an electricity token. */
    kwhMilli: quantityMilli.nullable().default(null),
  }),
  z.strictObject({
    kind: z.literal("fuel"),
    ...always,
    ...paid,
    litreMilli: quantityMilli.nullable().default(null),
    fullTank: z.boolean().nullable().default(null),
    odometerKm: kilometres.nullable().default(null),
  }),
  z.strictObject({
    kind: z.literal("service"),
    ...always,
    ...paid,
    odometerKm: kilometres.nullable().default(null),
  }),
  z.strictObject({ kind: z.literal("odometer"), ...always, odometerKm: kilometres }),
  z.strictObject({ kind: z.literal("note"), ...always, note }),
]);

/** One line in the logbook of a thing. What somebody paid stands only here. */
export const entry = z.object({
  id,
  thingId: id,
  /** The date that this payment belongs to. */
  dateId: id.nullable(),
  content: entryContent,
  createdBy: id.nullable(),
  files: z.array(file),
  version,
  createdAt: moment,
});
export type Entry = z.infer<typeof entry>;

/** Something that happened outside a date. A payment for a date goes through "done". */
export const addEntry = z.strictObject({ clientId: id, thingId: id, content: entryContent });

/**
 * Everything about the entry except its thing, its date and its kind. What is missing stays as it is, so
 * nothing here has a default. The server puts the changes into the content of now and reads the result
 * with `entryContent`.
 */
export const changeEntry = z.strictObject({
  version,
  content: z.strictObject({
    happenedOn: localDate.optional(),
    note: note.nullable().optional(),
    amountIdr: rupiah.nullable().optional(),
    paidBy: id.nullable().optional(),
    kwhMilli: quantityMilli.nullable().optional(),
    litreMilli: quantityMilli.nullable().optional(),
    fullTank: z.boolean().nullable().optional(),
    odometerKm: kilometres.nullable().optional(),
  }),
});

export const entryQuery = pageQuery.extend({ thingId: id.optional() });

export type EntryContent = z.output<typeof entryContent>;
