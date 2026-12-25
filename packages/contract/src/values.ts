import { z } from "zod";
import { locales } from "./languages.ts";
import { limits } from "./limits.ts";

/** UUIDv7 for new rows. An id is never a secret and never a permission. */
// Small letters, as the database writes them. Otherwise the same row has two names.
export const id = z.uuid().toLowerCase();

// Outside these years it is a typing mistake, and the database knows no year 0.
const inOurTime = (text: string) => text >= "1900" && text < "2200";

/** A day without a time, such as 2027-01-20. A day that does not exist is refused. */
export const localDate = z.iso.date({ abort: true }).refine(inOurTime);

/** A moment in UTC, such as 2027-01-20T00:00:00.000Z. */
export const moment = z.iso.datetime({ abort: true }).refine(inOurTime);

/** Whole rupiah. Where null is allowed it means "unknown", and 0 means "free". */
export const rupiah = z.int().nonnegative().max(limits.amountIdr);

/** A sum of amounts, which can be more than one amount may be. */
export const total = z.int().nonnegative();

export const kilometres = z.int().nonnegative().max(limits.odometerKm);

/** The version of the row that the person saw. An old one gets `409 stale`. */
// Not z.int32(), because the OpenAPI library would write it as any number.
export const version = z.int().positive().max(2_147_483_647);

// PostgreSQL cannot store the character U+0000, nor half of an emoji.
export const text = z.string().refine((value) => !value.includes("\0") && value.isWellFormed());

export const shortText = text.trim().min(1).max(limits.name);
export const note = text.trim().min(1).max(limits.note);

export const locale = z.enum(locales);
export type Locale = z.infer<typeof locale>;

/** Any zone that this computer knows, such as Asia/Singapore, because a phone can be anywhere. */
export const timeZone = text.max(64).refine((zone) => {
  try {
    // An offset such as +07:00 has no name, and older engines refuse it.
    return /^[A-Z]/.test(zone) && Boolean(new Intl.DateTimeFormat("en", { timeZone: zone }));
  } catch {
    return false;
  }
});

/** The key of a ready-made schedule. An older or newer version can know others, so it is no fixed list. */
export const templateId = z.string().regex(/^[a-z0-9-]{1,40}$/);

/** The zones of Indonesia, for a home. */
export const homeTimeZones = ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"] as const;
export const homeTimeZone = z.enum(homeTimeZones);

export const pageQuery = z.strictObject({
  after: text.min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(limits.pageSizeMax).default(limits.pageSize),
});

/** One page of a list. `next` goes into `?after=`, and null means that this was the last page. */
export const page = <Item extends z.ZodType>(item: Item) =>
  z.strictObject({ items: z.array(item), next: z.string().nullable() });

/** A short list that is always complete. */
export const listOf = <Item extends z.ZodType>(item: Item) => z.object({ items: z.array(item) });

/** For a step that needs nothing but the version that the person saw, such as putting something in the bin. */
export const versionOnly = z.strictObject({ version });
