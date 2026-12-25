import type { Day, Locale } from "@app/contract";
import { and, eq, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool, PoolClient } from "pg";
import type { Db } from "../db/as-person.ts";
import { channels, deliveries } from "../db/tables.ts";
import { errorKind, log } from "../log.ts";
import { type Mail, MailError, type SendMail } from "../mail.ts";
import { takeEmail } from "../mail-of-today.ts";
import { dayIn, timeIn } from "../time.ts";
import { PushError, type PushAddress, type PushMessage, type SendPush } from "../push/service.ts";
import { type Bot, type ChatMessage, sendTo, TelegramError } from "../telegram/bot.ts";
import { datesNow, messageOf } from "../telegram/dates.ts";
import { chatOfNews, newsOf, pushOfNews, textOfNews } from "./news.ts";
import { cover, dueFor, stillAtHome } from "./due.ts";
import { pushOf, pushOfTest, textOf } from "./text.ts";

type Reader = { personId: string; locale: Locale; timeZone: string };

/**
 * Makes the message of the day for everybody whose hour has come: in the app at once, and one that waits
 * for each channel. It says how many people it failed for, because nobody else would notice.
 */
export async function planSummaries(pool: Pool, now: Date, stopped?: AbortSignal): Promise<number> {
  const { rows } = await pool.query<Reader & { remindAt: string; last: Day | null }>(`
    select p.id as "personId", s.locale, s.time_zone as "timeZone", s.remind_at::text as "remindAt",
      (select max(slot) from app.delivery d
        where d.person_id = p.id and d.channel_id is null and d.kind = 'day'
          and d.send_at > now() - interval '3 days') as last
    from app.person p join app.person_setting s on s.person_id = p.id
    where p.erased_at is null and s.erase_requested_at is null
  `);
  let failed = 0;
  for (const { remindAt, last, ...reader } of rows) {
    if (stopped?.aborted) break;
    try {
      const today = dayIn(reader.timeZone, now);
      // Not twice for one day, also when the phone travels west over midnight.
      if (timeIn(reader.timeZone, now) < remindAt || (last !== null && today <= last)) continue;
      await drizzle(pool).transaction((db) => planSummary(db, reader, today));
    } catch (error) {
      failed++;
      log("a message cannot be planned", errorKind(error));
    }
  }
  return failed;
}

async function planSummary(db: Db, reader: Reader, today: Day): Promise<void> {
  const { personId } = reader;
  const inApp = await dueFor(db, reader.personId, null, today);
  const [message] = await db
    .insert(deliveries)
    // A day without news gets a row too, so that we look only once.
    .values({
      personId,
      kind: "day",
      slot: today,
      ...(inApp.length > 0 ? { status: "sent", sentAt: new Date() } : { status: "cancelled" }),
    })
    .onConflictDoNothing()
    .returning({ id: deliveries.id });
  // Another worker was faster.
  if (!message) return;
  await cover(db, message.id, inApp);

  const outside = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(eq(channels.personId, personId), eq(channels.status, "on")));
  for (const { id: channelId } of outside) {
    // What an older message still wanted to say is part of this one.
    await db
      .update(deliveries)
      .set({ status: "cancelled", payload: null })
      .where(
        and(
          eq(deliveries.channelId, channelId),
          eq(deliveries.kind, "day"),
          lt(deliveries.slot, today),
          or(
            inArray(deliveries.status, ["waiting", "retry", "unknown"]),
            and(eq(deliveries.status, "sending"), lt(deliveries.leaseUntil, sql`now()`)),
          ),
        ),
      );
    if ((await dueFor(db, reader.personId, channelId, today)).length > 0)
      await db.insert(deliveries).values({ personId, channelId, kind: "day", slot: today });
  }
}

// Whoever does not hear of it loses everything, so it does not wait behind news that anybody can cause.
function partOf({ code, owns }: { code: string; owns: boolean }) {
  if (code === "home_is_closing") return "closing";
  return owns && (code === "ownership_claimed" || code === "took_over") ? "claim" : "news";
}
const mostTries = 5;
const pauses = [1, 5, 15, 60]; // minutes

export type Sending = {
  sendMail: SendMail;
  /** Null when this environment has no bot. */
  bot: Bot | null;
  sendPush: SendPush;
  mailPerDay: number;
  /** Where the page is. */
  publicUrl: string;
  tokenFor: (personId: string, channelId: string) => string;
  now: () => Date;
};

const longest = 2 * 60_000;

/** Sends the emails and chats that wait. */
export const sendSummaries = (pool: Pool, how: Sending, stopped?: AbortSignal) =>
  sendWaiting(pool, how, false, stopped);

/**
 * Sends what waits for browsers. It has a line of its own, because the address comes from the person and one that
 * does not answer costs ten seconds. No email may wait for that.
 */
export const sendToBrowsers = (pool: Pool, how: Sending, stopped?: AbortSignal) =>
  sendWaiting(pool, how, true, stopped);

/** One after the other. After two minutes the rest is for the next time, so that new days get planned. */
async function sendWaiting(pool: Pool, how: Sending, toBrowsers: boolean, stopped?: AbortSignal) {
  const until = performance.now() + longest;
  while (performance.now() < until) {
    if (stopped?.aborted) return;
    const next = await take(pool, how, toBrowsers);
    if (next === "nothing") return;
    if (next === "skipped") continue;
    const { id, attempts } = next;
    const result =
      "mail" in next
        ? await sendMail(next, how)
        : "push" in next
          ? await sendBrowser(pool, next, how)
          : await sendChat(pool, next, how.bot!);
    await drizzle(pool)
      .update(deliveries)
      .set({ ...result, leaseUntil: null })
      // Not when another worker took it over, because we were too slow.
      .where(and(eq(deliveries.id, id), eq(deliveries.status, "sending"), eq(deliveries.attempts, attempts)));
  }
}

type Result = Partial<typeof deliveries.$inferInsert>;

async function sendMail({ mail, attempts }: TakenMail, how: Sending): Promise<Result> {
  try {
    await how.sendMail(mail);
    return { status: "sent", sentAt: new Date(), payload: null };
  } catch (error) {
    log("email not sent", { attempts, ...errorKind(error) });
    const code = error instanceof MailError ? error.code : null;
    // The email company will say the same about this address and this text every time.
    return tryLater(attempts, code, code === "400" || code === "422");
  }
}

/** A repeat takes the place of the first one, so a second try does no harm. */
async function sendBrowser(
  pool: Pool,
  { id, push, attempts, channelId }: TakenPush,
  how: Sending,
): Promise<Result> {
  const { to, ...message } = push;
  try {
    await how.sendPush(to, message, id);
    return { status: "sent", sentAt: new Date(), payload: null };
  } catch (error) {
    log("browser message not sent", { attempts, ...errorKind(error) });
    const { code, seconds } = error instanceof PushError ? error : new PushError("no_answer");
    if (code === "404" || code === "410") {
      // The browser is gone, or somebody turned it off there.
      await drizzle(pool).update(channels).set({ status: "broken" }).where(eq(channels.id, channelId));
      return { status: "cancelled", errorCode: code, payload: null };
    }
    if (code === "no_answer")
      // Their other browsers can be as slow, so the next person comes first.
      await pool.query(
        `update app.delivery d set send_at = greatest(send_at, now() + interval '1 minute') from app.channel c, app.channel mine
         where c.id = d.channel_id and c.kind = 'push' and c.person_id = mine.person_id and mine.id = $1
           and d.status in ('waiting', 'retry')`,
        [channelId],
      );
    const result = tryLater(attempts, code, ["400", "401", "403", "413"].includes(code));
    return result.status === "retry" && seconds !== null
      ? { ...result, sendAt: inMinutes(seconds / 60) }
      : result;
  }
}

/** What may have arrived is repeated once, because one message too many is better than a missed bill. */
async function sendChat(pool: Pool, taken: TakenChat, bot: Bot): Promise<Result> {
  const { attempts, chat, isRepeat, channelId } = taken;
  try {
    const providerId = await sendTo(bot, chat.to, chat);
    return { status: "sent", sentAt: new Date(), payload: null, providerId, errorCode: null };
  } catch (error) {
    log("telegram message not sent", { attempts, ...errorKind(error) });
    const { code, seconds, mayHaveArrived } =
      error instanceof TelegramError ? error : new TelegramError("no_answer", true);
    if (code === "403") {
      // The person blocked the bot. That is their choice and no reason for an alarm.
      await drizzle(pool).update(channels).set({ status: "broken" }).where(eq(channels.id, channelId));
      return { status: "cancelled", errorCode: code, payload: null };
    }
    const errorCode = isRepeat ? repeated : code;
    // It says how long, and nothing was tried.
    if (seconds !== null)
      return { status: "retry", errorCode, attempts: attempts - 1, sendAt: inMinutes(seconds / 60) };
    if (!mayHaveArrived) return tryLater(attempts, errorCode, code === "400");
    if (isRepeat) return { status: "failed", errorCode: code, payload: null };
    return { status: "unknown", errorCode: code, sendAt: inMinutes(1) };
  }
}

const repeated = "repeated";

const tryLater = (attempts: number, errorCode: string | null, hopeless: boolean): Result =>
  hopeless || attempts >= mostTries
    ? { status: "failed", errorCode, payload: null }
    : { status: "retry", errorCode, sendAt: inMinutes(pauses[attempts - 1]!) };

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** What was sent, word by word. The same key with other words would be refused. */
type Payload = Pick<Mail, "to" | "subject" | "text" | "stopUrl">;
type ChatPayload = ChatMessage & { to: string };
type TakenMail = { id: string; attempts: number; mail: Mail };
type TakenChat = {
  id: string;
  attempts: number;
  chat: ChatPayload;
  channelId: string;
  /** Whether an earlier try may have arrived. */
  isRepeat: boolean;
};
type PushPayload = PushMessage & { to: PushAddress };
type TakenPush = { id: string; attempts: number; push: PushPayload; channelId: string };
type Taken = TakenMail | TakenChat | TakenPush;

/**
 * Takes one message for two minutes. When this worker dies, another one sends the same words with the same
 * key, and the email company sends the email only once.
 */
async function take(pool: Pool, how: Sending, toBrowsers: boolean): Promise<Taken | "nothing" | "skipped"> {
  const client = await pool.connect();
  let broken: Error | undefined;
  let found: string | undefined;
  try {
    await client.query("begin");
    const taken = await takeInside(client, how, toBrowsers, (id) => (found = id));
    await client.query("commit");
    return taken;
  } catch (error) {
    await client.query("rollback").catch((problem: Error) => (broken = problem));
    if (broken || !found) throw error;
    // One that we cannot write must not hold back all others. The alarm still rings, because it is late.
    log("a message cannot be written", errorKind(error));
    await drizzle(client)
      .update(deliveries)
      .set({
        status: "retry",
        sendAt: inMinutes(5),
        // What may have arrived before stays known.
        errorCode: sql`case when ${deliveries.status} in ('unknown', 'sending') then ${repeated} else ${deliveries.errorCode} end`,
      })
      .where(and(eq(deliveries.id, found), ne(deliveries.status, "sent")));
    return "skipped";
  } finally {
    client.release(broken);
  }
}

async function takeInside(
  client: PoolClient,
  how: Sending,
  toBrowsers: boolean,
  foundOne: (id: string) => void,
): Promise<Taken | "nothing" | "skipped"> {
  const db = drizzle(client);
  const [row] = await db
    .select()
    .from(deliveries)
    .where(
      and(
        sql`${deliveries.channelId} in (select id from app.channel where (kind = 'push') = ${toBrowsers})`,
        or(
          and(
            inArray(deliveries.status, ["waiting", "retry", "unknown"]),
            lte(deliveries.sendAt, sql`now()`),
          ),
          and(eq(deliveries.status, "sending"), lt(deliveries.leaseUntil, sql`now()`)),
        ),
        // The one of yesterday can still be in the air, and only after it we know what is new.
        sql`not exists (select from app.delivery other where other.channel_id = ${deliveries.channelId}
          and other.id <> ${deliveries.id} and other.status = 'sending' and other.lease_until >= now())`,
      ),
    )
    .orderBy(deliveries.sendAt)
    .limit(1)
    .for("update", { skipLocked: true });
  if (!row) return "nothing";
  foundOne(row.id);
  const end = async (status: "cancelled" | "failed") => {
    await db.update(deliveries).set({ status, payload: null }).where(eq(deliveries.id, row.id));
    return "skipped" as const;
  };
  // Reminders and news have a part each, so one of them does not hold back the other.
  const putOff = async () => {
    await db
      .update(deliveries)
      .set({ sendAt: inMinutes(60), ...(row.attempts === 0 && { status: "waiting" }) })
      .where(eq(deliveries.id, row.id));
    return "skipped" as const;
  };
  if (row.attempts >= mostTries) return end("failed");

  const channelId = row.channelId!;
  // Read again, because the person can have left or ended the messages since.
  const { rows: readers } = await client.query<
    Reader & { email: string; kind: "email" | "telegram" | "push"; address: object }
  >(
    `select p.id as "personId", s.locale, s.time_zone as "timeZone", u.email, c.kind, c.address
     from app.person p join app.person_setting s on s.person_id = p.id
       join app.channel c on c.person_id = p.id join auth."user" u on u.id = p.id
     where c.id = $1 and c.status = 'on'
       -- Whoever signs out of a browser, from there or from afar, reads nothing in it any more.
       and (c.kind <> 'push' or exists (select from auth.session i where i.id = (c.address ->> 'session')::uuid
         and i.user_id = p.id and i.expires_at > now())) and p.erased_at is null and s.erase_requested_at is null`,
    [channelId],
  );
  const reader = readers[0];
  if (!reader) return end("cancelled");
  const { kind } = reader;
  const chat = (reader.address as { id?: string }).id;
  const isChat = kind === "telegram";
  const isMail = kind === "email";
  // A chat needs our bot.
  if (isChat && (!chat || how.bot === null)) return end("cancelled");
  const isRepeat = row.errorCode === repeated || row.status === "unknown" || row.status === "sending";
  // This worker died twice with it, so it may be there two times already.
  if (isChat && row.status === "sending" && row.errorCode === repeated) return end("failed");

  const token = how.tokenFor(reader.personId, channelId);
  const words = {
    locale: reader.locale,
    url: how.publicUrl,
    // Behind the #, so that it stands in no log. Opening the page ends nothing, because some mail
    // programs open every link by themselves.
    stopUrl: `${how.publicUrl}/stop-email#${token}`,
  };
  const stopUrl = `${how.publicUrl}/api/v1/mail/unsubscribe?token=${token}`;
  const today = dayIn(reader.timeZone, how.now());
  let payload = row.payload as Payload | ChatPayload | PushPayload | null;
  const inBrowser = (message: PushMessage) => ({ to: reader.address as PushAddress, ...message });
  if (row.kind === "test") {
    // Only a browser can be tried out.
    if (kind !== "push") return end("cancelled");
    payload = inBrowser(await pushOfTest(words));
  } else if (row.kind === "notice") {
    const news = await newsOf(client, row.id);
    if (!news) return end("cancelled");
    if (!payload) {
      if (isMail && !(await takeEmail(client, partOf(news), how.mailPerDay))) {
        log("no emails left for news today");
        return putOff();
      }
      const inWords = { ...words, timeZone: reader.timeZone };
      payload = isChat
        ? { to: chat!, ...(await chatOfNews(news, inWords)) }
        : kind === "push"
          ? inBrowser(await pushOfNews(news, inWords))
          : { to: reader.email, ...(await textOfNews(news, inWords)), stopUrl };
    }
  } else if (payload) {
    // These words are from an earlier try and cannot change any more. On another day they would be wrong, and
    // somebody who left a home since then must not read about it. What it said about other homes comes
    // tomorrow, and stands in the app already.
    if (row.slot < today || !(await stillAtHome(db, row.id, reader.personId))) return end("cancelled");
  } else {
    const due = await dueFor(db, reader.personId, channelId, today);
    // Paid, snoozed or left since then.
    if (due.length === 0) return end("cancelled");
    // The email company does not count what it refused, so only the first try takes one. Nothing is saved
    // before, because by the time there are emails again the list can be another one.
    if (isMail && !(await takeEmail(client, "reminder", how.mailPerDay))) {
      log("no emails left for reminders today");
      return putOff();
    }
    await cover(db, row.id, due);
    payload = isChat
      ? { to: chat!, ...(await chatOfDay(db, row.id, reader, today, how.publicUrl)) }
      : kind === "push"
        ? inBrowser(await pushOf(due, { ...words, today }))
        : { to: reader.email, ...(await textOf(due, { ...words, today })), stopUrl };
  }
  const attempts = row.attempts + 1;
  await db
    .update(deliveries)
    .set({
      status: "sending",
      attempts,
      payload,
      leaseUntil: inMinutes(2),
      ...(isChat && { errorCode: isRepeat ? repeated : null }),
    })
    .where(eq(deliveries.id, row.id));
  if ("buttons" in payload) return { id: row.id, attempts, chat: payload, channelId, isRepeat };
  if ("title" in payload) return { id: row.id, attempts, push: payload, channelId };
  return { id: row.id, attempts, mail: { ...payload, key: row.id } };
}

/** Made from the dates that the message covers, as after each press on a button. */
async function chatOfDay(db: Db, messageId: string, { personId, locale }: Reader, today: Day, url: string) {
  return messageOf(await datesNow(db, personId, { messageId }, today), { personId, locale, today, url });
}
