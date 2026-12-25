import { z } from "zod";
import { telegramText } from "../agreements.ts";
import { scheduleModes } from "../dates/index.ts";
import { id, listOf, localDate, moment, shortText, templateId } from "../values.ts";
import { thingKinds } from "./things.ts";

/** The one message of a day, with everything that asked for attention on that day in all homes. */
export const message = z.object({
  id,
  day: localDate,
  sentAt: moment,
  readAt: moment.nullable(),
  /** As they are now. Without those that are gone or that the person may not see any more. */
  dates: z.array(
    z.object({
      id,
      homeId: id,
      thing: z.object({ id, name: shortText, kind: z.enum(thingKinds), template: templateId.nullable() }),
      title: shortText,
      mode: z.enum(scheduleModes),
      template: templateId.nullable(),
      day: localDate.nullable(),
      status: z.enum(["open", "done", "skipped"]),
    }),
  ),
});
export type Message = z.infer<typeof message>;

/** News about a home that did not wait for the morning. */
export const noticeCodes = [
  "wants_to_join",
  "welcome_home",
  "no_longer_in_home",
  "new_owner",
  "you_are_owner",
  "home_is_closing",
  "home_stays_open",
  "ownership_claimed",
  "claim_ended",
  "took_over",
  "taken_back",
] as const;
export const notice = z.object({
  id,
  code: z.enum(noticeCodes),
  at: moment,
  readAt: moment.nullable(),
  /** Null when the person does not live there any more. */
  home: z.object({ id, name: shortText }).nullable(),
  /** Whom it is about, when their name is known. */
  person: shortText.nullable(),
  /** When it happens, for news about something to come. */
  on: moment.nullable(),
});
export type Notice = z.infer<typeof notice>;

/** A way in which messages leave the app. `broken` means that the last ones did not arrive. */
export const channel = z.object({
  id,
  kind: z.enum(["email", "push", "telegram"]),
  label: z.string().nullable(),
  status: z.enum(["on", "off", "broken"]),
});
export type Channel = z.infer<typeof channel>;

/** With the channels that this server has, so that nobody is offered one that cannot work. */
export const channelList = listOf(
  channel.extend({
    /** The browser that asks, when its own messages are on. */
    isThis: z.boolean(),
    /** SHA-256 of the address that its messages go to, so that the browser can see whether that is its own. */
    addressHash: z.string().nullable(),
  }),
).extend({
  offers: z.array(z.enum(["telegram"])),
  /** What a browser needs before it lets us send. Null while this server cannot. */
  pushKey: z.string().nullable(),
});
export type ChannelList = z.infer<typeof channelList>;

/** Says that the person agrees to what that text says. */
export const linkTelegram = z.strictObject({ agreed: z.literal(telegramText) });
/** Opens the bot. It works for ten minutes and one time. */
export const telegramLink = z.object({ address: z.url() });

const base64url = z.string().regex(/^[\w-]+$/);
/** Turns on messages in the browser that asks. The address and the keys come from that browser. */
export const connectPush = z.strictObject({
  address: z.url({ protocol: /^https$/ }).max(1000),
  key: base64url.length(87),
  secret: base64url.length(22),
});

export const changeChannel = z.strictObject({ on: z.boolean() });

/** The link in an email that ends the emails. Whoever has it can do nothing else. */
export const stopEmails = z.strictObject({ token: z.string().max(300) });
