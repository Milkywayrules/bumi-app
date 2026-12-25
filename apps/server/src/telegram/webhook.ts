import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { brand, changeId, type ErrorCode, id, type Locale } from "@app/contract";
import { allMessages } from "@app/messages/server";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { Pool } from "pg";
import { createTranslator } from "use-intl/core";
import { z } from "zod";
import { type AtHome, changeNow, type Homes } from "../commands/at-home.ts";
import { dateOf, editDate, finishDate } from "../commands/dates.ts";
import { undo } from "../commands/history.ts";
import { asPerson, type Db } from "../db/as-person.ts";
import { channels, deliveries, events, occurrences, personSettings } from "../db/tables.ts";
import type { App } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { inTurn } from "../http/turns.ts";
import { errorKind, log } from "../log.ts";
import type { InBackground } from "../background.ts";
import type { SendMail } from "../mail.ts";
import { takeEmail } from "../mail-of-today.ts";
import { secondsToWait } from "../sign-in/limit.ts";
import type { Seal } from "../sign-in/seal.ts";
import { dayIn } from "../time.ts";
import { type Bot, type ChatMessage, rewrite, sendTo, webhookPath } from "./bot.ts";
import { plain } from "../reminders/text.ts";
import { datesNow, messageOf, tomorrow } from "./dates.ts";
import { disconnect, hashOf } from "./link.ts";

// Only what we use. Telegram adds fields whenever it likes.
const user = z.object({
  id: z.int(),
  is_bot: z.boolean(),
  first_name: z.string(),
  language_code: z.string().optional(),
});
const chat = z.object({ id: z.int(), type: z.string() });
const update = z.object({
  update_id: z.int(),
  message: z.object({ from: user, chat, text: z.string().default("") }).optional(),
  callback_query: z
    .object({
      id: z.string(),
      from: user,
      message: z.object({ message_id: z.int(), chat }),
      data: z.string().default(""),
    })
    .optional(),
});

/** What a button carries. It only says what was pressed, never who may do it. */
const onDate = z.tuple([z.enum(["done", "claim", "release", "snooze"]), id, z.coerce.number().int()]);
const onOpen = z.tuple([z.literal("open"), id]);
const onUndo = z.tuple([z.literal("undo"), changeId]);
const onLink = z.tuple([z.literal("link"), z.string()]);

type Needs = {
  web: Pool;
  auth: Pool;
  seal: Seal;
  publicUrl: string;
  sendMail: SendMail;
  mailPerDay: number;
  inBackground: InBackground;
};
type From = z.output<typeof user>;
/** Somebody whose Telegram belongs to an account. */
type Known = { personId: string; channelId: string; locale: Locale; today: string };
type Pressed = { queryId: string; chat: string; messageId: number };

/** Where Telegram brings what people write to the bot and which buttons they press. */
export function telegramWebhook(
  app: App,
  bot: Bot,
  homes: Homes,
  { web, auth, seal, publicUrl, sendMail, mailPerDay, inBackground }: Needs,
  now: () => Date,
) {
  app.post(webhookPath, async (c) => {
    if (!isSame(c.req.header("X-Telegram-Bot-Api-Secret-Token") ?? "", bot.secret))
      throw new Refusal("not_found");
    const read = update.safeParse(await c.req.json().catch(() => null));
    // Telegram repeats what we refuse, so everything else ends well.
    const done = c.body(null, 200);
    if (!read.success) return done;
    const { update_id: updateId, message, callback_query: click } = read.data;
    const from = (message ?? click)?.from;
    const where = message?.chat ?? click?.message.chat;
    // In a group everybody would read about this home.
    if (!from || !where || from.is_bot || where.type !== "private") return done;
    const who = String(from.id);
    if ((await secondsToWait(web, seal("telegram", who), 40, 60)) > 0) return done;
    // Noted before the work, so nothing ever happens twice.
    const { rowCount } = await web.query(
      "insert into app.telegram_update (update_id) values ($1) on conflict do nothing",
      [updateId],
    );
    if (rowCount === 0) return done;
    try {
      await inTurn(`telegram ${who}`, async () => {
        const chatId = String(where.id);
        if (message) return hear(from, chatId, message.text.trim());
        const { id: queryId, data, message: on } = click!;
        await press(from, { queryId, chat: chatId, messageId: on.message_id }, data);
      });
    } catch (error) {
      log("telegram update failed", { requestId: c.get("requestId"), ...errorKind(error) });
    }
    return done;
  });

  async function find(from: From): Promise<Known | null> {
    const { rows } = await web.query<{ id: string | null }>("select app.person_for_telegram($1) as id", [
      String(from.id),
    ]);
    const personId = rows[0]?.id;
    if (!personId) return null;
    return asPerson(web, personId, async (db) => {
      // It is the same as opening the page.
      await db.execute(sql`select app.i_am_here()`);
      const [channel] = await db
        .update(channels)
        // Whoever writes to the bot does not block it any more.
        .set({ status: "on" })
        .where(isTheirs(personId))
        .returning({ id: channels.id });
      const settings = await settingsOf(db, personId);
      if (!channel || !settings) return null;
      const { locale, timeZone } = settings;
      return { personId, channelId: channel.id, locale, today: dayIn(timeZone, now()) };
    });
  }

  async function hear(from: From, chatId: string, text: string): Promise<void> {
    const known = await find(from);
    const t = await wordsFor(known?.locale ?? localeOf(from));
    const say = (words: string, buttons: ChatMessage["buttons"] = []) =>
      sendTo(bot, chatId, { text: words, buttons });
    const names = { name: brand.name, url: `${publicUrl}/settings` };
    const [command, token] = text.split(/\s+/, 2);
    if (command === "/start" && token) {
      const { rows } = await web.query<{ name: string | null; is_live: boolean }>(
        "select app.telegram_link_name($1) as name",
        [hashOf(token)],
      );
      const account = rows[0]?.name;
      if (account === null || account === undefined) return void (await say(t("linkOld", names)));
      // Whoever has no name yet made the link a moment ago and knows it.
      const question = account ? t("ask", { ...names, account: plain(account) }) : t("askNameless", names);
      return void (await say(question, [
        [{ text: t("yes"), callback_data: `link ${token}` }],
        [{ text: t("no"), callback_data: "link" }],
      ]));
    }
    if (!known) return void (await say(t("stranger", names)));
    if (command === "/stop") {
      await asPerson(web, known.personId, (db) => disconnect(db, known.channelId));
      return void (await say(t("stopped", names)));
    }
    await say(t("help", names));
  }

  async function press(from: From, pressed: Pressed, data: string): Promise<void> {
    const known = await find(from);
    const t = await wordsFor(known?.locale ?? localeOf(from));
    // The button turns until it hears from us.
    const tell = (text?: string) =>
      bot
        .call("answerCallbackQuery", { callback_query_id: pressed.queryId, ...(text && { text }) })
        .catch((error: unknown) => log("press not answered", errorKind(error)));
    const show = (text: string) => rewrite(bot, pressed.chat, pressed.messageId, { text, buttons: [] });
    const parts = data.split(" ");
    const names = { name: brand.name, url: `${publicUrl}/settings` };

    if (data === "link") return void (await Promise.all([tell(), show(t("notLinked"))]));
    const link = onLink.safeParse(parts);
    if (link.success) {
      const isLinked = await use(link.data[1], from, pressed.chat);
      const text = isLinked ? "linked" : isLinked === null ? "linkOld" : "taken";
      return void (await Promise.all([tell(), show(t(text, names))]));
    }
    if (!known) return void (await tell(t("strangerShort")));

    try {
      const { shown, said, dateId } = await run(known, parts, t);
      await tell(said);
      await draw(known, pressed, shown, dateId);
    } catch (error) {
      if (!(error instanceof Refusal)) {
        await tell(t("failed"));
        throw error;
      }
      await tell(await whyNot(error.code, known.locale));
      const dateId = onDate.safeParse(parts).data?.[1];
      // The second press of a quick thumb must not take the way back from the first one.
      const back =
        dateId && ["already_closed", "stale"].includes(error.code)
          ? await lastChange(known.personId, dateId)
          : null;
      await draw(known, pressed, { undo: back }, dateId);
    }
  }

  /** Null when the link is old, and false when this Telegram belongs to another account. */
  async function use(token: string, from: From, chatId: string): Promise<boolean | null> {
    const { rows } = await web.query<{ is_linked: boolean | null }>(
      "select app.use_telegram_link($1, $2, $3) as is_linked",
      [hashOf(token), String(from.id), { id: chatId }],
    );
    const isLinked = rows[0]!.is_linked;
    if (isLinked) {
      const { rows: people } = await web.query<{ id: string }>("select app.person_for_telegram($1) as id", [
        String(from.id),
      ]);
      const personId = people[0]!.id;
      // So that the settings show which Telegram it is.
      const label = [...from.first_name].slice(0, 80).join("");
      const locale = await asPerson(web, personId, async (db) => {
        await db.update(channels).set({ label }).where(isTheirs(personId));
        return (await settingsOf(db, personId))!.locale;
      });
      inBackground("say that Telegram is connected", tellByEmail(personId, label, locale));
    }
    return isLinked;
  }

  /** Somebody else can have done it on an open phone. */
  async function tellByEmail(personId: string, label: string, locale: Locale): Promise<void> {
    const { rows } = await auth.query<{ email: string }>('select email from auth."user" where id = $1', [
      personId,
    ]);
    if (!rows[0]) return;
    // As a code, because it is about who gets into the account.
    if (!(await takeEmail(web, "code", mailPerDay))) return log("no emails left to say who connected");
    const messages = allMessages[locale];
    const t = createTranslator({ locale, messages, namespace: "mail.telegram" });
    const values = { name: brand.name, person: plain(label), url: `${publicUrl}/settings` };
    await sendMail({
      to: rows[0].email,
      subject: t("subject", values),
      text: t("text", values),
      key: randomUUID(),
    });
  }

  type Done = { shown: { opened?: string; undo?: string | null }; said?: string; dateId?: string };

  /** Does what the button says, with the same steps and the same walls as the page. */
  async function run({ personId }: Known, parts: string[], t: Words): Promise<Done> {
    const person = { id: personId };
    const open = onOpen.safeParse(parts);
    if (open.success) return { shown: { opened: open.data[1] }, dateId: open.data[1] };

    const back = onUndo.safeParse(parts);
    if (back.success) {
      const change = back.data[1];
      const [about] = await asPerson(web, personId, (db) =>
        db
          .select({ homeId: events.householdId, dateId: events.objectId })
          .from(events)
          .where(
            and(
              eq(events.changeId, change),
              eq(events.objectType, "occurrence"),
              eq(events.action, "update"),
            ),
          )
          .limit(1),
      );
      if (!about) throw new Refusal("not_found");
      const { homeId, dateId } = about;
      await homes.countChange(person);
      await homes.enter(person, homeId, true, (at) => undo(at, change));
      return { shown: {}, said: t("undone"), dateId };
    }

    const pressed = onDate.safeParse(parts);
    // "list", or a button from a version that is gone.
    if (!pressed.success) return { shown: {} };
    const [what, dateId, version] = pressed.data;
    const homeId = await homeOf(personId, (db) =>
      db.select({ id: occurrences.householdId }).from(occurrences).where(eq(occurrences.id, dateId)),
    );
    await homes.countChange(person);
    const { change, isUnknown } = await homes.enter(person, homeId, true, async (at) => ({
      isUnknown: await act(at, what, dateId, version),
      change: await changeNow(at),
    }));
    const said = what === "done" && isUnknown ? t("saidNoAmount") : t(`said.${what}`);
    return { shown: { undo: change }, said, dateId };
  }

  /** The last thing that happened to a date, when this person did it a moment ago. */
  async function lastChange(personId: string, dateId: string): Promise<string | null> {
    const [last] = await asPerson(web, personId, (db) =>
      db
        .select({ id: events.changeId, by: events.personId })
        .from(events)
        .where(
          and(
            eq(events.objectId, dateId),
            eq(events.objectType, "occurrence"),
            gt(events.at, sql`now() - interval '1 minute'`),
          ),
        )
        .orderBy(desc(events.id))
        .limit(1),
    );
    return last?.by === personId ? last.id : null;
  }

  async function homeOf(personId: string, look: (db: Db) => PromiseLike<{ id: string }[]>) {
    const [found] = await asPerson(web, personId, async (db) => look(db));
    if (!found) throw new Refusal("not_found");
    return found.id;
  }

  /** Writes the message again, as things are now. */
  async function draw(
    { personId, channelId, locale, today }: Known,
    { chat: chatId, messageId }: Pressed,
    shown: Done["shown"],
    dateId?: string,
  ): Promise<void> {
    const dates = await asPerson(web, personId, async (db) => {
      const [message] = await db
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(and(eq(deliveries.channelId, channelId), eq(deliveries.providerId, String(messageId))));
      if (message) return datesNow(db, personId, { messageId: message.id }, today);
      // We never heard that this message arrived, so we only know which date was pressed.
      return dateId ? datesNow(db, personId, { dateId }, today) : null;
    });
    if (!dates) return;
    const reader = { personId, locale, today, url: publicUrl };
    await rewrite(bot, chatId, messageId, await messageOf(dates, reader, shown));
  }
}

/** Whether the amount stays unknown. */
async function act(
  at: AtHome,
  what: z.output<typeof onDate>[0],
  dateId: string,
  version: number,
): Promise<boolean> {
  if (what !== "done") {
    const values = what === "snooze" ? { snoozedUntil: tomorrow(at.today) } : { claimed: what === "claim" };
    await editDate(at, dateId, { version, ...values });
    return false;
  }
  const { billedIdr, paidIdr } = await dateOf(at, dateId);
  // Only what somebody read from this bill. The usual amount is a guess, and nobody looked at it here.
  const amountIdr = billedIdr === null ? null : Math.max(0, billedIdr - paidIdr);
  await finishDate(at, dateId, {
    clientId: randomUUID(),
    version,
    settledOn: at.today,
    payment: { amountIdr, paidBy: at.person.id, note: null, partial: false },
  });
  return amountIdr === null;
}

async function settingsOf(db: Db, personId: string) {
  const [settings] = await db
    .select({ locale: personSettings.locale, timeZone: personSettings.timeZone })
    .from(personSettings)
    .where(eq(personSettings.personId, personId));
  return settings;
}

const isTheirs = (personId: string) => and(eq(channels.personId, personId), eq(channels.kind, "telegram"));

const localeOf = ({ language_code: code = "id" }: From): Locale =>
  /^(id|ms|jv|su)\b/.test(code) ? "id" : "en";

async function wordsFor(locale: Locale) {
  return createTranslator({ locale, messages: allMessages[locale], namespace: "telegram" });
}
type Words = Awaited<ReturnType<typeof wordsFor>>;

async function whyNot(code: ErrorCode, locale: Locale): Promise<string> {
  const messages = allMessages[locale];
  return createTranslator({ locale, messages, namespace: "errors" })(code);
}

const digest = (text: string) => createHash("sha256").update(text).digest();
const isSame = (one: string, other: string) => timingSafeEqual(digest(one), digest(other));
