import { z } from "zod";
import { logoColorNames, logoExtraNames, logoFaceNames, logoRoofNames, logoStyles } from "../logo.ts";
import { id, locale, shortText, timeZone } from "../values.ts";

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

/** Goes up only when a step of the tour really changed, because everybody is then asked once more. */
export const tourVersion = 1;
/** What somebody answered when we offered the tour. Whatever it was, we do not ask again. */
export const tourAnswer = z.strictObject({
  version: z.int().min(1).max(1000),
  status: z.enum(["done", "skipped", "later"]),
  /** Where they stopped, from 0, among the steps that they saw. A home with one bill has only three. */
  step: z.int().min(0).max(3),
});
export type TourAnswer = z.infer<typeof tourAnswer>;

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
  /** Null while nobody asked them. */
  tour: tourAnswer.nullable(),
});
export type Me = z.infer<typeof me>;

export const changeMe = z.strictObject({
  name: shortText.optional(),
  locale: locale.optional(),
  timeZone: timeZone.optional(),
  remindAt: remindAt.optional(),
  iconPack: z.enum(iconPacks).optional(),
  logo: logoLook.optional(),
  tour: tourAnswer.optional(),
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
