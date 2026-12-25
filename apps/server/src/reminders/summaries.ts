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
import { newsOf, textOfNews } from "./news.ts";
import { cover, dueFor, stillAtHome } from "./due.ts";
import { textOf } from "./text.ts";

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

  const emails = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(eq(channels.personId, personId), eq(channels.kind, "email"), eq(channels.status, "on")));
  for (const { id: channelId } of emails) {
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
            inArray(deliveries.status, ["waiting", "retry"]),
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
  mailPerDay: number;
  /** Where the page is. */
  publicUrl: string;
  tokenFor: (personId: string, channelId: string) => string;
  now: () => Date;
};

/** Sends everything that waits, one after the other. */
export async function sendSummaries(pool: Pool, how: Sending, stopped?: AbortSignal): Promise<void> {
  for (;;) {
    if (stopped?.aborted) return;
    const next = await take(pool, how);
    if (next === "nothing") return;
    if (next === "skipped") continue;
    const { id, attempts, mail } = next;
    let result: Partial<typeof deliveries.$inferInsert>;
    try {
      await how.sendMail(mail);
      result = { status: "sent", sentAt: new Date(), payload: null };
    } catch (error) {
      log("email not sent", { attempts, ...errorKind(error) });
      const code = error instanceof MailError ? error.code : null;
      // The email company will say the same about this address and this text every time.
      const hopeless = code === "400" || code === "422" || attempts >= mostTries;
      result = hopeless
        ? { status: "failed", errorCode: code, payload: null }
        : { status: "retry", errorCode: code, sendAt: inMinutes(pauses[attempts - 1]!) };
    }
    await drizzle(pool)
      .update(deliveries)
      .set({ ...result, leaseUntil: null })
      // Not when another worker took it over, because we were too slow.
      .where(and(eq(deliveries.id, id), eq(deliveries.status, "sending"), eq(deliveries.attempts, attempts)));
  }
}

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** What was sent, word by word. The same key with other words would be refused. */
type Payload = Pick<Mail, "to" | "subject" | "text" | "stopUrl">;
type Taken = { id: string; attempts: number; mail: Mail };

/**
 * Takes one message for two minutes. When this worker dies, another one sends the same words with the same
 * key, and the email company sends the email only once.
 */
async function take(pool: Pool, how: Sending): Promise<Taken | "nothing" | "skipped"> {
  const client = await pool.connect();
  let broken: Error | undefined;
  let found: string | undefined;
  try {
    await client.query("begin");
    const taken = await takeInside(client, how, (id) => (found = id));
    await client.query("commit");
    return taken;
  } catch (error) {
    await client.query("rollback").catch((problem: Error) => (broken = problem));
    if (broken || !found) throw error;
    // One that we cannot write must not hold back all others. The alarm still rings, because it is late.
    log("a message cannot be written", errorKind(error));
    await drizzle(client)
      .update(deliveries)
      .set({ status: "retry", sendAt: inMinutes(5) })
      .where(and(eq(deliveries.id, found), ne(deliveries.status, "sent")));
    return "skipped";
  } finally {
    client.release(broken);
  }
}

async function takeInside(
  client: PoolClient,
  how: Sending,
  foundOne: (id: string) => void,
): Promise<Taken | "nothing" | "skipped"> {
  const db = drizzle(client);
  const [row] = await db
    .select()
    .from(deliveries)
    .where(
      and(
        inArray(deliveries.kind, ["day", "notice"]),
        sql`${deliveries.channelId} is not null`,
        or(
          and(inArray(deliveries.status, ["waiting", "retry"]), lte(deliveries.sendAt, sql`now()`)),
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
  // Read again, because the person can have left or ended the emails since.
  const { rows: readers } = await client.query<Reader & { email: string }>(
    `select p.id as "personId", s.locale, s.time_zone as "timeZone", u.email
     from app.person p join app.person_setting s on s.person_id = p.id
       join app.channel c on c.person_id = p.id join auth."user" u on u.id = p.id
     where c.id = $1 and c.status = 'on' and p.erased_at is null and s.erase_requested_at is null`,
    [channelId],
  );
  const reader = readers[0];
  if (!reader) return end("cancelled");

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
  let payload = row.payload as Payload | null;
  if (row.kind === "notice") {
    const news = await newsOf(client, row.id);
    if (!news) return end("cancelled");
    if (!payload) {
      if (!(await takeEmail(client, partOf(news), how.mailPerDay))) {
        log("no emails left for news today");
        return putOff();
      }
      payload = {
        to: reader.email,
        ...(await textOfNews(news, { ...words, timeZone: reader.timeZone })),
        stopUrl,
      };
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
    if (!(await takeEmail(client, "reminder", how.mailPerDay))) {
      log("no emails left for reminders today");
      return putOff();
    }
    await cover(db, row.id, due);
    payload = { to: reader.email, ...(await textOf(due, { ...words, today })), stopUrl };
  }
  const attempts = row.attempts + 1;
  await db
    .update(deliveries)
    .set({ status: "sending", attempts, payload, leaseUntil: inMinutes(2) })
    .where(eq(deliveries.id, row.id));
  return { id: row.id, attempts, mail: { ...payload, key: row.id } };
}
