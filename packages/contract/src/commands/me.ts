import { z } from "zod";
import { logoColorNames, logoExtraNames, logoFaceNames, logoRoofNames, logoStyles } from "../logo.ts";
import { id, locale, moment, shortText, timeZone } from "../values.ts";

export const iconPacks = ["3d", "sticker"] as const;

/** Between 5 in the morning and 9 in the evening, in the time zone of the person. */
const remindAt = z.string().regex(/^(?:(?:0[5-9]|1\d|20):[0-5]\d|21:00)$/);

/** How the logo looks for this person inside the app. */
export const logoLook = z.strictObject({
  color: z.enum(logoColorNames),
  face: z.enum(logoFaceNames),
  roof: z.enum(logoRoofNames),
  style: z.enum(logoStyles),
});

/** The person who is signed in. Only they see this. */
export const me = z.object({
  id,
  /** Null until they told us. */
  name: shortText.nullable(),
  email: z.string(),
  locale,
  timeZone,
  remindAt,
  iconPack: z.enum(iconPacks),
  logo: logoLook,
  /** For the days around an event. After them it is null again by itself. */
  logoExtra: z.enum(logoExtraNames).nullable(),
});
export type Me = z.infer<typeof me>;

export const changeMe = z.strictObject({
  name: shortText.optional(),
  locale: locale.optional(),
  timeZone: timeZone.optional(),
  remindAt: remindAt.optional(),
  iconPack: z.enum(iconPacks).optional(),
  logo: logoLook.optional(),
  /** Only one that `logoExtrasOn` offers today. */
  logoExtra: z.enum(logoExtraNames).nullable().optional(),
});

/** What becomes of each home when this person deletes their account. */
export const goingAway = z.object({
  homes: z.array(
    z.object({
      id,
      name: shortText,
      /** Nobody else lives there, others stay, or others would be left without an owner. */
      ending: z.enum(["erase", "leave", "needs_owner"]),
    }),
  ),
});
export type GoingAway = z.infer<typeof goingAway>;

export const consentTopics = ["privacy", "adult", "telegram", "proof"] as const;
/** The name of a text that we published. The server refuses one that it does not know. */
const textVersion = z.string().regex(/^[a-z0-9.-]{1,40}$/);

export const consent = z.object({
  id,
  topic: z.enum(consentTopics),
  textVersion,
  givenAt: moment,
  withdrawnAt: moment.nullable(),
});

/** What somebody agrees to, with the version of the text that they saw. */
export const giveConsent = z.strictObject({ topic: z.enum(consentTopics), textVersion });
