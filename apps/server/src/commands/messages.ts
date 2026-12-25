import {
  changeChannel,
  channel,
  channelList,
  connectPush,
  id,
  limits,
  linkTelegram,
  listOf,
  message,
  notice,
  noticeCodes,
  page,
  pageQuery,
  stopEmails,
  telegramLink,
} from "@app/contract";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { asPerson, type Db } from "../db/as-person.ts";
import { theDay } from "../db/conditions.ts";
import {
  channels,
  deliveries,
  deliveryItems,
  households,
  occurrences,
  people,
  schedules,
  things,
} from "../db/tables.ts";
import type { commands } from "../http/command.ts";
import { Refusal } from "../http/refusal.ts";
import { inTurn } from "../http/turns.ts";
import { errorKind, log } from "../log.ts";
import { day, hour, mustBeFew } from "../sign-in/limit.ts";
import type { Seal } from "../sign-in/seal.ts";
import type { MustBeFresh } from "./sign-in.ts";
import { isPush, isPushIn, sessionOf } from "../push/channels.ts";
import { areKeys } from "../push/seal.ts";
import { isPushAddress, openPushKey, type PushAddress } from "../push/service.ts";
import type { Bot } from "../telegram/bot.ts";
import { disconnect, newLink } from "../telegram/link.ts";
import { openReader } from "../reminders/stop-link.ts";

const one = z.strictObject({ id });
export const stopEmailsPath = "/api/v1/mail/unsubscribe";

type Needs = { web: Pool; seal: Seal; bot: Bot | null };

export function messagesCommands(
  { forAnyone, forPerson }: ReturnType<typeof commands>,
  { web, seal, bot }: Needs,
  mustBeFresh: MustBeFresh,
) {
  const pushKey = openPushKey(web);
  forPerson(
    {
      method: "get",
      path: "/api/v1/messages",
      name: "listMessages",
      search: pageQuery.extend({ after: id.optional() }),
      answer: page(message),
    },
    (person, { search: { after, limit } }) =>
      asPerson(web, person.id, async (db) => {
        const rows = await db
          .select()
          .from(deliveries)
          .where(
            and(
              eq(deliveries.personId, person.id),
              eq(deliveries.kind, "day"),
              isNull(deliveries.channelId),
              eq(deliveries.status, "sent"),
              after ? lt(deliveries.id, after) : undefined,
            ),
          )
          .orderBy(desc(deliveries.id))
          .limit(limit + 1);
        const shown = rows.slice(0, limit);
        const dates = await datesIn(
          db,
          shown.map((row) => row.id),
        );
        return {
          items: shown.map((row) => ({
            id: row.id,
            day: row.slot,
            sentAt: row.sentAt!.toISOString(),
            readAt: row.readAt?.toISOString() ?? null,
            dates: dates.filter(({ messageId }) => messageId === row.id).map(({ date }) => date),
          })),
          next: rows.length > limit ? shown.at(-1)!.id : null,
        };
      }),
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/messages/{id}/read",
      name: "readMessage",
      params: one,
      refuses: ["not_found"],
    },
    (person, { params }) =>
      asPerson(web, person.id, async (db) => {
        const { rowCount } = await db
          .update(deliveries)
          .set({ readAt: sql`coalesce(${deliveries.readAt}, now())` })
          .where(
            and(
              eq(deliveries.id, params.id),
              eq(deliveries.personId, person.id),
              isNull(deliveries.channelId),
              or(eq(deliveries.status, "sent"), eq(deliveries.kind, "notice")),
            ),
          );
        if (rowCount === 0) throw new Refusal("not_found");
      }),
  );

  // Inside the app a notice is there at once, so its row does not wait for the worker.
  forPerson(
    { method: "get", path: "/api/v1/notices", name: "listNotices", answer: listOf(notice) },
    (person) =>
      asPerson(web, person.id, async (db) => {
        const rows = await db
          .select({
            id: deliveries.id,
            code: sql<string>`${deliveries.notice} ->> 'code'`,
            at: deliveries.sendAt,
            readAt: deliveries.readAt,
            home: { id: households.id, name: households.name },
            person: people.name,
            on: sql<string | null>`${deliveries.notice} ->> 'on'`,
          })
          .from(deliveries)
          // The walls hide the name of a home and of a person that is not near any more.
          .leftJoin(households, sql`${households.id} = (${deliveries.notice} ->> 'home')::uuid`)
          .leftJoin(people, sql`${people.id} = (${deliveries.notice} ->> 'person')::uuid`)
          .where(
            and(
              eq(deliveries.personId, person.id),
              eq(deliveries.kind, "notice"),
              isNull(deliveries.channelId),
              // The database can already know news that this version has no words for.
              inArray(sql`${deliveries.notice} ->> 'code'`, [...noticeCodes]),
            ),
          )
          .orderBy(desc(deliveries.sendAt))
          .limit(30);
        return {
          items: rows.map(({ code, at, readAt, on, ...row }) => ({
            ...row,
            code: code as (typeof noticeCodes)[number],
            at: at.toISOString(),
            readAt: readAt?.toISOString() ?? null,
            on: on && new Date(on).toISOString(),
          })),
        };
      }),
  );

  forPerson(
    { method: "get", path: "/api/v1/channels", name: "listChannels", answer: channelList },
    (person) =>
      asPerson(web, person.id, async (db) => {
        const rows = await db
          .select()
          .from(channels)
          .where(eq(channels.personId, person.id))
          .orderBy(asc(channels.id));
        return {
          items: rows.map((row) => {
            const isThis = sessionOf(row) === person.sessionId;
            return { ...row, isThis, addressHash: isThis ? row.externalId : null };
          }),
          offers: bot ? ["telegram" as const] : [],
          pushKey: await pushKey(),
        };
      }),
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/channels",
      name: "connectPush",
      body: connectPush,
      answer: channel,
      refuses: ["full"],
    },
    async (person, { body: { address, ...keys }, c }) => {
      if (!isPushAddress(address))
        throw new Refusal("invalid", { fields: [{ path: "address", code: "not_an_option" }] });
      if (!areKeys(keys)) throw new Refusal("invalid", { fields: [{ path: "key", code: "wrong_format" }] });
      await mustBeFew(web, seal("push connect", person.id), 30, hour);
      const to: PushAddress = { url: address, ...keys, session: person.sessionId };
      const hash = hashOf(address);
      const label = c.req.header("User-Agent")?.slice(0, 300) ?? null;
      return asPerson(web, person.id, async (db) => {
        // The browser gives another address now and then, and the one before is dead then.
        await db
          .delete(channels)
          .where(and(isPushIn(person.id, person.sessionId), ne(channels.externalId, hash)));
        const { rows } = await db.execute<{ id: string }>(
          sql`select app.turn_on_push(${hash}, ${JSON.stringify(to)}::jsonb, ${label}) as id`,
        );
        if ((await db.$count(channels, isPush(person.id))) > limits.browsers)
          throw new Refusal("full", { params: { most: limits.browsers } });
        const [row] = await db.select().from(channels).where(eq(channels.id, rows[0]!.id));
        return row!;
      });
    },
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/channels/{id}/test",
      name: "testChannel",
      params: one,
      refuses: ["not_found"],
    },
    async (person, { params }) => {
      // For the person and not for the browser, because somebody can turn it off and on to get a new one.
      await mustBeFew(web, seal("push test", person.id), 10, hour);
      await asPerson(web, person.id, async (db) => {
        if (
          (await db.$count(
            channels,
            and(isPush(person.id), eq(channels.id, params.id), eq(channels.status, "on")),
          )) === 0
        )
          throw new Refusal("not_found");
        await db.execute(sql`select app.send_test(${params.id})`);
      });
    },
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/channels/telegram-link",
      name: "linkTelegram",
      body: linkTelegram,
      answer: telegramLink,
      refuses: ["not_found", "not_ready", "fresh_code_needed"],
    },
    async (person) => {
      if (!bot) throw new Refusal("not_found");
      // Whoever connects reads and answers in the name of this person for as long as it lasts.
      await mustBeFresh(person);
      await mustBeFew(web, seal("telegram link", person.id), 10, day);
      const name = await bot.name().catch((error: unknown) => {
        log("the bot has no name", errorKind(error));
        throw new Refusal("not_ready");
      });
      const token = await asPerson(web, person.id, (db) => newLink(db, person.id));
      return { address: `https://t.me/${name}?start=${token}` };
    },
  );

  forPerson(
    {
      method: "post",
      path: "/api/v1/channels/{id}/disconnect",
      name: "disconnectChannel",
      params: one,
      refuses: ["not_found"],
    },
    (person, { params }) =>
      asPerson(web, person.id, async (db) => {
        const { rowCount } = await db
          .delete(channels)
          .where(and(isPush(person.id), eq(channels.id, params.id)));
        if (rowCount === 0) await disconnect(db, params.id);
      }),
  );

  forPerson(
    {
      method: "patch",
      path: "/api/v1/channels/{id}",
      name: "changeChannel",
      params: one,
      body: changeChannel,
      answer: channel,
      refuses: ["not_found"],
    },
    (person, { params, body: { on } }) =>
      asPerson(web, person.id, async (db) => {
        const row = await turn(db, person.id, params.id, on);
        if (!row) throw new Refusal("not_found");
        return row;
      }),
  );

  const readToken = openReader(web);
  // For mail programs and for the page behind the link. The token alone decides, so no session is needed.
  forAnyone(
    {
      method: "post",
      path: stopEmailsPath,
      name: "stopEmails",
      search: stopEmails,
      refuses: ["gone", "too_many"],
    },
    async ({ search: { token } }) => {
      const whose = await readToken(token);
      if (!whose) throw new Refusal("gone");
      const { personId, channelId } = whose;
      // A line of its own, because whoever has an old email must not hold up the app of that person.
      await inTurn(`stop ${personId}`, () =>
        asPerson(web, personId, (db) => turn(db, personId, channelId, false)),
      );
    },
  );
}

const hashOf = (text: string) => createHash("sha256").update(text).digest("base64url");

async function turn(db: Db, personId: string, channelId: string, on: boolean) {
  const [row] = await db
    .update(channels)
    .set({ status: on ? "on" : "off" })
    .where(
      and(
        eq(channels.id, channelId),
        eq(channels.personId, personId),
        // The others are connected or they are not.
        eq(channels.kind, "email"),
      ),
    )
    .returning();
  return row;
}

/** The walls of the database hide the dates of a home where the person lives no more. */
async function datesIn(db: Db, messageIds: string[]) {
  if (messageIds.length === 0) return [];
  const rows = await db
    .selectDistinct({
      messageId: deliveryItems.deliveryId,
      id: occurrences.id,
      homeId: occurrences.householdId,
      thing: { id: things.id, name: things.name, kind: things.kind, template: things.template },
      title: schedules.title,
      mode: schedules.mode,
      template: schedules.template,
      day: theDay,
      status: occurrences.status,
    })
    .from(deliveryItems)
    .innerJoin(occurrences, eq(occurrences.id, deliveryItems.occurrenceId))
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .innerJoin(things, eq(things.id, schedules.thingId))
    .where(
      and(
        inArray(deliveryItems.deliveryId, messageIds),
        ne(occurrences.status, "replaced"),
        isNull(schedules.deletedAt),
        isNull(things.deletedAt),
      ),
    )
    .orderBy(sql`${theDay} asc nulls last`, asc(occurrences.id));
  return rows.map(({ messageId, status, ...date }) => ({
    messageId,
    date: { ...date, status: status as "open" | "done" | "skipped" },
  }));
}
