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

/** A proof: a photo of a receipt, or a PDF. */
export const file = z.object({
  id,
  name,
  mediaType: z.enum(fileTypes),
  bytes,
  /** Until we have looked at it, nobody can open it. */
  state: z.enum(["waiting", "ready"]),
  createdAt: moment,
});
export type File = z.infer<typeof file>;

/** Asks for a place to upload one file with exactly this size and type. */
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

/** The browser sends the file straight to the storage, with exactly these headers. */
export const upload = z.object({
  file,
  url: z.url(),
  headers: z.record(z.string(), z.string()),
  expiresAt: moment,
});

/** A short-lived address of a file. Whoever has it can open the file until then. */
export const fileLink = z.object({ url: z.url(), expiresAt: moment });
