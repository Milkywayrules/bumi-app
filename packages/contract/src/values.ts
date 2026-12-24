import { z } from "zod";
import { limits } from "./limits.ts";

/** UUIDv7 for new rows. An id is never a secret and never a permission. */
export const id = z.uuid();

/** A day without a time, such as 2027-01-20. A day that does not exist is refused. */
export const localDate = z.iso.date();

/** A moment in UTC, such as 2027-01-20T00:00:00.000Z. */
export const moment = z.iso.datetime();

/** Whole rupiah. Where null is allowed it means "unknown", and 0 means "free". */
export const rupiah = z.int().nonnegative().max(limits.amountIdr);

export const kilometres = z.int().nonnegative().max(limits.odometerKm);

/** The version of the row that the person saw. An old one gets `409 stale`. */
export const version = z.int().positive();

export const shortText = z.string().trim().min(1).max(limits.name);
export const note = z.string().trim().min(1).max(limits.note);

export const locales = ["id", "en"] as const;
export const locale = z.enum(locales);
export type Locale = z.infer<typeof locale>;

/** The zones of Indonesia, for a home. */
export const homeTimeZone = z.enum(["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"]);

export const pageQuery = z.strictObject({
  after: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(limits.pageSizeMax).default(limits.pageSize),
});

/** One page of a list. `next` goes into `?after=`, and null means that this was the last page. */
export const page = <Item extends z.ZodType>(item: Item) =>
  z.strictObject({ items: z.array(item), next: z.string().nullable() });
