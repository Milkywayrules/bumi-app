import { z } from "zod";
import { id, locale, moment, text } from "../values.ts";

/** Written in small letters, so that one person never gets two accounts. */
export const emailAddress = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** Asks for a code. The answer is the same for every address, also for one that we do not know. */
export const askCode = z.strictObject({ email: emailAddress, locale });

/** Works only in the browser that asked for the code. */
export const signIn = z.strictObject({
  // People copy it with spaces around it or in the middle.
  code: text.transform((typed) => typed.replaceAll(/\s/g, "")).pipe(z.string().regex(/^\d{6}$/)),
  /** For a new account only. Afterwards the settings of the person count. */
  locale: locale.optional(),
  /** Any text, because a phone can report a zone that we do not know, and nobody should stay outside for that. */
  timeZone: text.max(64).optional(),
});

/** A browser in which the person is signed in. */
export const device = z.object({
  id,
  /** What the browser says about itself. The page makes words out of it. */
  browser: z.string(),
  signedInAt: moment,
  /** On which day it was last used, about. */
  seenAt: moment,
  isThis: z.boolean(),
});
export type Device = z.infer<typeof device>;
