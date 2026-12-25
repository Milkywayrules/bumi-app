import { z } from "zod";
import { limits } from "../limits.ts";
import { id, localDate, moment, note, shortText, templateId, text, version } from "../values.ts";
import { addSchedule, schedule } from "./schedules.ts";

export const thingKinds = ["utility", "vehicle", "appliance", "home", "document", "other"] as const;

/** Somebody without an account, as a word such as "Ibu". Never a date of birth or anything else about them. */
const forWhom = text.trim().min(1).max(limits.forWhom);

/** What the papers of a vehicle say. The name of a thing is enough for everything else. */
const details = z.strictObject({
  /** As it stands on the plate, such as "D 1234 ABC". */
  plate: shortText.max(limits.plate).nullable(),
  /** Where the tax is paid, as ISO 3166-2, such as ID-JB. Null when we know no rule for it. */
  province: z
    .string()
    .regex(/^ID-[A-Z]{2}$/)
    .nullable(),
  /** Such as "Daikin 1/2 PK". */
  brand: shortText.max(limits.brand).nullable().default(null),
  /** Where it stands at home. */
  room: shortText.max(limits.room).nullable().default(null),
  boughtOn: localDate.nullable().default(null),
});
const noDetails = { plate: null, province: null, brand: null, room: null, boughtOn: null };

const values = {
  name: shortText,
  forWhom: forWhom.nullable(),
  note: note.nullable(),
  details,
};

/** Something that a home takes care of: the electricity, a motorbike, a contract. */
export const thing = z.object({
  id,
  kind: z.enum(thingKinds),
  template: templateId.nullable(),
  ...values,
  version,
  createdAt: moment,
  /** Sold or thrown away. Its history stays, and it reminds nobody. */
  archivedAt: moment.nullable(),
});
export type Thing = z.infer<typeof thing>;

/** One thing as its own page shows it, and the answer to a new one. */
export const wholeThing = thing.extend({ schedules: z.array(schedule) });
export type WholeThing = z.infer<typeof wholeThing>;

/** A thing with its first schedules, in one step, so that a new bill never exists without its dates. */
export const addThing = z.strictObject({
  clientId: id,
  kind: z.enum(thingKinds),
  template: templateId.nullable().default(null),
  name: values.name,
  forWhom: values.forWhom.default(null),
  note: values.note.default(null),
  details: values.details.default(noDetails),
  schedules: z.array(addSchedule).max(limits.schedulesAtOnce).default([]),
});

export const changeThing = z.strictObject({
  version,
  name: values.name.optional(),
  forWhom: values.forWhom.optional(),
  note: values.note.optional(),
  details: values.details.optional(),
});

/**
 * From the private space to a shared home. Nobody can take that back, because others may have seen it.
 * `everything` moves the thing with its payments, proofs and history. `fresh_start` makes a copy that goes on
 * from the open dates, and archives the private one.
 */
export const shareThing = z.discriminatedUnion("keep", [
  z.strictObject({
    keep: z.literal("everything"),
    version,
    to: id,
    /** Erases first what is in the bin under this thing. Otherwise the answer is `bin_not_empty`. */
    eraseBin: z.boolean().default(false),
  }),
  z.strictObject({ keep: z.literal("fresh_start"), version, to: id, clientId: id }),
]);

/** A copy of a shared thing for the person alone. The shared one stays as it is. */
export const copyThing = z.strictObject({ clientId: id });

/** Where the thing is now. */
export const placeOfThing = z.object({ homeId: id, thingId: id });

/** Sold or thrown away, or back again. */
export const archiveThing = z.strictObject({ version, archived: z.boolean() });
