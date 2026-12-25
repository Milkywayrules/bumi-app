import { addDays, brand, type Day, dayMeans, type Locale } from "@app/contract";
import { allMessages } from "@app/messages/server";
import { createFormatter, createTranslator } from "use-intl/core";
import type { PushMessage } from "../push/service.ts";
import type { Due } from "./due.ts";

const mostLines = 20;
const mostInBrowser = 4;

/**
 * A name comes from somebody at home, and the email comes from us. So a name never brings a line of its own,
 * hidden characters, or an address that a mail program turns into a link.
 * Numbers stay as they are, so a price can still be read. The price is that a bare number can become a link.
 */
export const harmless = (text: string) =>
  text
    .replaceAll(/(?!\s)[\p{Cc}\p{Cf}]/gu, "") // first, because one can stand between two spaces
    .replaceAll(/\s+/g, " ")
    .trim()
    .replaceAll("://", " ")
    // A letter written as %63 is a letter again in an address.
    .replaceAll(/[%\uFE6A\uFF05](?=[0-9a-f\uFF10-\uFF19\uFF21-\uFF26\uFF41-\uFF46]{2})/giu, "% ")
    .replaceAll(/(?<=\S)[.\u3002\uFF0E\uFF61](?=[^\s\p{Nd}\p{P}])/gu, ". ");

/** For Telegram, which also turns @names into links, and /words into commands that one tap sends. */
export const plain = (name: string) =>
  harmless(name)
    .replaceAll(/[@＠](?=\S)/gu, "$& ")
    .replaceAll(/(?<![\p{L}\p{N}_])\/ ?|\/(?![\p{L}\p{N}_]) ?/gu, "/ ");

const mostLetters = 40;
/** For a browser, where a whole message has to fit into 4096 bytes. */
export const short = (name: string) => {
  const letters = [...harmless(name)];
  return letters.length > mostLetters ? `${letters.slice(0, mostLetters - 1).join("")}…` : letters.join("");
};

/**
 * `when` says how a day is seen from today, and `nameOf` gives the day alone. What somebody can read days after
 * `today` names the day instead of saying "tomorrow".
 */
export async function wordsForDays(locale: Locale, today: Day, readLater = false) {
  const t = createTranslator({ locale, messages: allMessages[locale], namespace: "mail.day.when" });
  const format = createFormatter({ locale });
  const nameOf = (day: Day) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
  const when = (date: { day: Day | null } & Parameters<typeof dayMeans>[0]) => {
    const { day } = date;
    if (day === null) return t("unknown");
    const means = dayMeans(date);
    if (!readLater && day === today) return t(`${means}.today`);
    if (!readLater && day === addDays(today, 1)) return t(`${means}.tomorrow`);
    return t(`${means}.${day < today ? "late" : "later"}`, { day: nameOf(day) });
  };
  return { when, nameOf };
}

/** The lines of a day. They have names and days, and no amount, because a locked phone may show them. */
async function linesOf(
  due: Due[],
  { locale, today }: { locale: Locale; today: Day },
  { most, forBrowser = false }: { most: number; forBrowser?: boolean },
) {
  const t = createTranslator({ locale, messages: allMessages[locale], namespace: "mail.day" });
  const { when } = await wordsForDays(locale, today, forBrowser);
  const name = forBrowser ? short : harmless;
  const shared = due.filter((one) => !one.personal);
  const hidden = due.length - shared.length;
  const manyHomes = new Set(shared.map(({ home }) => home)).size > 1;
  const lines = shared.slice(0, most).map((one) => {
    const { thing, title, home } = one;
    const values = { thing: name(thing), title: name(title), when: when(one) };
    return manyHomes ? t("lineAtHome", { ...values, home: name(home) }) : t("line", values);
  });
  if (shared.length > most) lines.push(t("more", { count: shared.length - most }));
  if (hidden > 0) lines.push(t("personal", { count: hidden }));
  return { t, lines };
}

/** The message of a day in a browser. A phone shows only a few lines of it, and one that was off shows it days later. */
export async function pushOf(
  due: Due[],
  { url: home, ...how }: { locale: Locale; today: Day; url: string },
): Promise<PushMessage> {
  const url = `${home}/reminders`;
  const { t, lines } = await linesOf(due, how, { most: mostInBrowser, forBrowser: true });
  // With one bill, that bill is the news.
  if (due.length === 1) return { title: lines[0]!, body: "", url };
  return { title: t("subject", { count: due.length }), body: lines.join("\n"), url };
}

export async function pushOfTest({ locale, url }: { locale: Locale; url: string }): Promise<PushMessage> {
  const t = createTranslator({ locale, messages: allMessages[locale], namespace: "mail.test" });
  return { title: t("title"), body: t("text", { name: brand.name }), url: `${url}/settings` };
}

/** The email of a day. */
export async function textOf(
  due: Due[],
  { url, stopUrl, ...how }: { locale: Locale; today: Day; url: string; stopUrl: string },
): Promise<{ subject: string; text: string }> {
  const { t, lines } = await linesOf(due, how, { most: mostLines });
  return {
    subject: t("subject", { count: due.length }),
    text: [
      lines.map((line) => `- ${line}`).join("\n"),
      t("open", { name: brand.name, url }),
      t("stop", { url: stopUrl }),
    ].join("\n\n"),
  };
}
