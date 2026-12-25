import { z } from "zod";
import { limits } from "../limits.ts";
import { homeTimeZone, id, listOf, moment, shortText, version } from "../values.ts";

export const roles = ["owner", "member"] as const;

export const home = z.object({
  id,
  /** The place for things that only this person sees. It has no name of its own. */
  personal: z.boolean(),
  name: shortText,
  timeZone: homeTimeZone,
  /** What the person who asks is here. */
  role: z.enum(roles),
  /** They get no reminders from this home. */
  muted: z.boolean(),
  successorId: id.nullable(),
  version,
  /** The home is closing: until this moment it can be read and not changed. */
  erasedOn: moment.nullable(),
});
export type Home = z.infer<typeof home>;

/** Beside the homes of a person those where an owner still has to say yes. */
export const homesOfPerson = listOf(home).extend({ waiting: z.array(z.object({ id, name: shortText })) });
export type HomesOfPerson = z.infer<typeof homesOfPerson>;

export const addHome = z.strictObject({ name: shortText, timeZone: homeTimeZone });
/**
 * A new home with a copy of these things, for somebody who goes their own way. The old home stays as it is, and
 * the two have nothing in common afterwards. Payments, proofs and history stay behind.
 */
export const copyHome = z.strictObject({
  clientId: id,
  name: shortText,
  thingIds: z.array(id).min(1).max(limits.things),
});
/** The zone counts only when the private space is new. */
export const openPrivateSpace = z.strictObject({ timeZone: homeTimeZone });
export const changeHome = z.strictObject({
  version,
  name: shortText.optional(),
  timeZone: homeTimeZone.optional(),
  /** Who may take over sooner when no owner is around any more. */
  successorId: id.nullable().optional(),
});

/** `atOnce` counts only when nobody else was at home in the last 30 days. The answer says what happens. */
export const closeHome = z.strictObject({ atOnce: z.boolean() });
export const homeClosing = z.object({ erasedOn: moment });

/** When no owner was here for 60 days, somebody who has lived there for 90 can ask to become one. */
export const claimState = z.object({
  mayClaim: z.boolean(),
  /** Any owner who opens the app before `on` ends these. */
  waiting: z.array(z.object({ name: shortText.nullable(), isMine: z.boolean(), on: moment })),
  /** Somebody took over. Until `until`, an owner from before can take the home back. */
  taken: z.object({ name: shortText.nullable(), isMine: z.boolean(), until: moment }).nullable(),
  /** Whom the person who asks can remove, because they took over long ago and heard nothing since. */
  silentOwners: z.array(id),
});
export type ClaimState = z.infer<typeof claimState>;

/** Also people who left, because their name stands on old payments. */
export const member = z.object({
  personId: id,
  /** Null when the person erased their account. */
  name: shortText.nullable(),
  role: z.enum(roles),
  state: z.enum(["waiting", "at_home", "left"]),
  /** Left once. Somebody who asks to come back can have another name now. */
  livedHere: z.boolean(),
});
export type Member = z.infer<typeof member>;

/** Only an owner makes somebody an owner, and only the person themself turns the reminders of a home off. */
export const changeMember = z.strictObject({
  role: z.enum(roles).optional(),
  muted: z.boolean().optional(),
});

/** An invitation that still works. Its secret is shown once, to whoever made it. */
export const invitation = z.object({ id, expiresAt: moment });
export type Invitation = z.infer<typeof invitation>;
/** 32 random bytes. In the link they stand behind the #, so that they reach no log. */
export const invitationToken = z.string().regex(/^[\w-]{43}$/);
export const newInvitation = invitation.extend({ token: invitationToken });
export const useInvitation = z.strictObject({ token: invitationToken });
/** What the invited person sees before they say yes, and after. */
export const invitedTo = z.object({
  home: z.object({ id, name: shortText }),
  state: z.enum(["invited", "waiting", "at_home"]),
});
export type InvitedTo = z.infer<typeof invitedTo>;
