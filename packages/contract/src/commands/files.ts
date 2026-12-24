import { z } from "zod";
import { fileTypes, limits } from "../limits.ts";
import { id, moment, text } from "../values.ts";

// Slashes, control characters and marks that turn the direction of writing can disguise what a file is.
const name = text
  .trim()
  .min(1)
  .max(limits.fileName)
  .refine((value) => !/[\p{Cc}\p{Bidi_Control}/\\]/u.test(value));
const bytes = z.int().positive().max(limits.file.bytes);

/** A proof: a photo of a receipt, or a PDF. Only one that we have looked at is ever shown. */
export const file = z.object({
  id,
  name,
  mediaType: z.enum(fileTypes),
  bytes,
  createdAt: moment,
});
export type File = z.infer<typeof file>;

/** Announces one file. Its bytes follow in a second request, which can be repeated. */
export const addFile = z.strictObject({
  /** It proves a payment, or something about the thing itself, such as a warranty card. */
  of: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("entry"), id }),
    z.strictObject({ type: z.literal("thing"), id }),
  ]),
  name,
  mediaType: z.enum(fileTypes),
  bytes,
});

/** Where to send the bytes, for the next 12 hours. */
export const announcedFile = z.object({ id });

/** The proofs of a thing itself, such as a warranty card. Those of a payment come with the payment. */
export const fileQuery = z.strictObject({ thingId: id });
export const fileList = z.object({ items: z.array(file) });
