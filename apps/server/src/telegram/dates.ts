import { addDays, brand, type Day, dayThatCounts, type Locale, type ScheduleMode } from "@app/contract";
import { loadMessages } from "@app/messages";
import { and, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { createTranslator } from "use-intl/core";
import type { Db } from "../db/as-person.ts";
import {
  deliveryItems,
  households,
  memberships,
  occurrences,
  people,
  schedules,
  things,
} from "../db/tables.ts";
import { atHome, inOrder } from "../reminders/due.ts";
import { harmless, wordsForDays } from "../reminders/text.ts";
import type { Button, ChatMessage } from "./bot.ts";

export type ToldDate = {
  id: string;
  version: number;
  thing: string;
  title: string;
  mode: ScheduleMode;
  template: string | null;
  home: string;
  personal: boolean;
  day: Day | null;
  status: string;
  snoozedUntil: Day | null;
  claimedBy: string | null;
  claimedName: string | null;
  countsKm: boolean;
  /** Whether anybody else lives there. */
  several: boolean;
};

/** The dates of one message as they are now, or one date. Only those of homes where the person lives. */
export async function datesNow(
  db: Db,
  personId: string,
  which: { messageId: string } | { dateId: string },
  today: Day,
): Promise<ToldDate[]> {
  const claimer = alias(people, "claimer");
  const isIt: SQL =
    "dateId" in which
      ? eq(occurrences.id, which.dateId)
      : sql`exists (select from ${deliveryItems} where ${deliveryItems.occurrenceId} = ${occurrences.id}
          and ${deliveryItems.deliveryId} = ${which.messageId})`;
  const rows = await db
    .select({
      date: occurrences,
      title: schedules.title,
      mode: schedules.mode,
      template: schedules.template,
      everyKm: schedules.everyKm,
      thing: things.name,
      home: households,
      claimedName: claimer.name,
      several: sql<boolean>`(select count(*) from app.membership m where m.household_id = ${households.id}
        and m.approved_at is not null and m.left_at is null) > 1`,
    })
    .from(occurrences)
    .innerJoin(schedules, eq(schedules.id, occurrences.scheduleId))
    .innerJoin(things, eq(things.id, schedules.thingId))
    .innerJoin(households, eq(households.id, occurrences.householdId))
    .innerJoin(memberships, eq(memberships.householdId, households.id))
    .leftJoin(claimer, eq(claimer.id, occurrences.claimedBy))
    .where(
      and(
        isIt,
        atHome(personId),
        ne(occurrences.status, "replaced"),
        isNull(schedules.deletedAt),
        isNull(things.deletedAt),
        isNull(things.archivedAt),
      ),
    );
  return rows
    .map(({ date, title, mode, template, everyKm, thing, home, claimedName, several }) => ({
      id: date.id,
      version: date.version,
      thing,
      title,
      mode,
      template,
      home: home.name,
      personal: home.personalOf !== null,
      day: dayThatCounts(date),
      status: date.status,
      snoozedUntil: date.snoozedUntil,
      claimedBy: date.claimedBy,
      claimedName,
      countsKm: everyKm !== null,
      several,
    }))
    .toSorted((a, b) => inOrder(a.day, b.day, today) || a.id.localeCompare(b.id));
}

type Reader = { personId: string; locale: Locale; today: Day; url: string };
/** What the person did last with this message. */
type Shown = { opened?: string | undefined; undo?: string | null };

// Telegram takes 4096 characters, and names can be long.
const mostLines = 10;
const mostLetters = 4096;
const mostOnButton = 40;

/** A name in a message. Telegram also turns @names into links, and /words into commands that one tap sends. */
export const plain = (name: string) =>
  harmless(name)
    .replaceAll(/[@＠](?=\S)/gu, "$& ")
    .replaceAll(/(?<![\p{L}\p{N}_])\/ ?|\/(?![\p{L}\p{N}_]) ?/gu, "/ ");

/**
 * The message of a day. It says the same as the email, without amounts and without names from the private
 * space, and each date that can be answered has buttons.
 */
export async function messageOf(dates: ToldDate[], reader: Reader, shown: Shown = {}): Promise<ChatMessage> {
  let message: ChatMessage;
  let lines = mostLines;
  do message = await written(dates, reader, shown, lines--);
  while (message.text.length > mostLetters && lines > 0);
  return message;
}

async function written(
  dates: ToldDate[],
  { personId, locale, today, url }: Reader,
  { opened, undo }: Shown,
  most: number,
): Promise<ChatMessage> {
  const messages = await loadMessages[locale]();
  const t = createTranslator({ locale, messages, namespace: "telegram.day" });
  const day = createTranslator({ locale, messages, namespace: "mail.day" });
  const { when, nameOf } = await wordsForDays(locale, today);
  const shared = dates.filter(({ personal }) => !personal);
  const hidden = dates.filter(({ personal, status }) => personal && status === "open").length;
  const shown = shared.slice(0, most);
  const manyHomes = new Set(shared.map(({ home }) => home)).size > 1;
  const isQuiet = ({ snoozedUntil }: ToldDate) => snoozedUntil !== null && snoozedUntil > today;
  const isMine = ({ claimedBy }: ToldDate) => claimedBy === null || claimedBy === personId;
  const left = dates.filter((date) => date.status === "open" && !isQuiet(date) && isMine(date)).length;

  // With more than one line each has a number, which stays when the others are done.
  const lines = shown.map((date, index) => {
    const names = { thing: plain(date.thing), title: plain(date.title), home: plain(date.home) };
    const isDone = date.status !== "open";
    const state = isDone ? t(date.status === "skipped" ? "skipped" : "done") : when(date);
    const line = day(manyHomes ? "lineAtHome" : "line", { ...names, when: state });
    const more = [
      !isDone &&
        date.claimedBy !== null &&
        (date.claimedBy === personId
          ? t("mine")
          : t("theirs", { person: date.claimedName ? plain(date.claimedName) : t("somebody") })),
      !isDone && isQuiet(date) && t("quiet", { day: nameOf(date.snoozedUntil!) }),
    ].filter((part) => part !== false);
    return `${isDone ? "✓" : shown.length > 1 ? `${index + 1}.` : "•"} ${[line, ...more].join(", ")}`;
  });
  if (shared.length > most) lines.push(day("more", { count: shared.length - most }));
  if (hidden > 0) lines.push(`• ${day("personal", { count: hidden })}`);

  // Two homes can have the same name and the same bill. Then nobody could know which one a button means, and
  // only the page can tell them apart.
  const hasTwin = (date: ToldDate) =>
    shared.some(
      (other) =>
        other !== date &&
        other.status === "open" &&
        other.day === date.day &&
        (["thing", "title", "home"] as const).every((part) => plain(other[part]) === plain(date[part])),
    );
  const buttonsOf = (date: ToldDate): Button[] => {
    const press = (what: string) => `${what} ${date.id} ${date.version}`;
    const buttons: Button[] = [];
    if (date.day === null || hasTwin(date)) return buttons;
    // The odometer has to be read first, and there is no field for it here.
    if (!date.countsKm) buttons.push({ text: t("markDone"), callback_data: press("done") });
    if (date.several)
      buttons.push(
        date.claimedBy === personId
          ? { text: t("release"), callback_data: press("release") }
          : { text: t("claim"), callback_data: press("claim") },
      );
    if (!isQuiet(date)) buttons.push({ text: t("snooze"), callback_data: press("snooze") });
    return buttons;
  };
  const open = shown.filter((date) => date.status === "open" && buttonsOf(date).length > 0);
  const one = open.length === 1 ? open[0] : open.find(({ id }) => id === opened);
  // The number is what tells two bills apart, and the rest helps to find it.
  const wordsFor = (date: ToldDate) => {
    const { thing, title } = date;
    const isAlone = open.filter((other) => other.thing === thing).length === 1;
    const words = isAlone ? plain(thing) : `${shorten(plain(thing), 16)}: ${plain(title)}`;
    return shorten(`${shown.indexOf(date) + 1}. ${words}`, mostOnButton);
  };
  const buttons: Button[][] = undo ? [[{ text: t("undo"), callback_data: `undo ${undo}` }]] : [];
  if (one) {
    buttons.push(...buttonsOf(one).map((button) => [button]));
    if (open.length > 1) buttons.push([{ text: t("back"), callback_data: "list" }]);
  } else {
    for (const date of open) buttons.push([{ text: wordsFor(date), callback_data: `open ${date.id}` }]);
  }
  const title = left > 0 ? day("subject", { count: left }) : t("nothingLeft");
  const isOneOfMany = shown.filter(({ status }) => status === "open").length > 1;
  const asks = one
    ? isOneOfMany && t("which", { thing: lines[shown.indexOf(one)]! })
    : open.length > 1 && t("choose");
  return {
    text: [title, lines.join("\n"), asks, t("open", { name: brand.name, url })].filter(Boolean).join("\n\n"),
    buttons,
  };
}

const shorten = (name: string, most: number) => {
  const letters = [...name];
  return letters.length > most ? `${letters.slice(0, most - 1).join("")}…` : name;
};

export const tomorrow = (today: Day) => addDays(today, 1);
