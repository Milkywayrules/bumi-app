import { addDays, brand, type Day, dayMeans, type Locale } from "@app/contract";
import { allMessages } from "@app/messages/server";
import { createFormatter, createTranslator } from "use-intl/core";
import type { Due } from "./due.ts";

const mostLines = 20;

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

/** `when` says how a day is seen from today, and `nameOf` gives the day alone. */
export async function wordsForDays(locale: Locale, today: Day) {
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
    if (day === today) return t(`${means}.today`);
    if (day === addDays(today, 1)) return t(`${means}.tomorrow`);
    return t(`${means}.${day < today ? "late" : "later"}`, { day: nameOf(day) });
  };
  return { when, nameOf };
}

/** The email of a day. It has names and days, and no amount, because a locked phone may show it. */
export async function textOf(
  due: Due[],
  { locale, today, url, stopUrl }: { locale: Locale; today: Day; url: string; stopUrl: string },
): Promise<{ subject: string; text: string }> {
  const t = createTranslator({ locale, messages: allMessages[locale], namespace: "mail.day" });
  const { when } = await wordsForDays(locale, today);
  const shared = due.filter((one) => !one.personal);
  const hidden = due.length - shared.length;
  const manyHomes = new Set(shared.map(({ home }) => home)).size > 1;
  const lines = shared.slice(0, mostLines).map((one) => {
    const { thing, title, home } = one;
    const values = { thing: harmless(thing), title: harmless(title), when: when(one) };
    return manyHomes ? t("lineAtHome", { ...values, home: harmless(home) }) : t("line", values);
  });
  if (shared.length > mostLines) lines.push(t("more", { count: shared.length - mostLines }));
  if (hidden > 0) lines.push(t("personal", { count: hidden }));
  return {
    subject: t("subject", { count: due.length }),
    text: [
      lines.map((line) => `- ${line}`).join("\n"),
      t("open", { name: brand.name, url }),
      t("stop", { url: stopUrl }),
    ].join("\n\n"),
  };
}
