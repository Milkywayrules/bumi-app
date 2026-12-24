import { addDays, brand, type Day, type Locale } from "@app/contract";
import { loadMessages } from "@app/messages";
import { createFormatter, createTranslator } from "use-intl/core";
import type { Due } from "./due.ts";

const mostLines = 20;

/** A name can hold a line break, and then it would look like a sentence of ours. */
const oneLine = (text: string) => text.replaceAll(/\s+/g, " ");

/** The email of a day. It has names and days, and no amount, because a locked phone may show it. */
export async function textOf(
  due: Due[],
  { locale, today, url, stopUrl }: { locale: Locale; today: Day; url: string; stopUrl: string },
): Promise<{ subject: string; text: string }> {
  const t = createTranslator({ locale, messages: await loadMessages[locale](), namespace: "mail.day" });
  const format = createFormatter({ locale });
  const when = (day: Day | null) => {
    if (day === null) return t("when.unknown");
    if (day === today) return t("when.today");
    if (day === addDays(today, 1)) return t("when.tomorrow");
    const written = format.dateTime(new Date(`${day}T00:00:00Z`), {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
    return day < today ? t("when.late", { day: written }) : t("when.later", { day: written });
  };
  const shared = due.filter((one) => !one.personal);
  const hidden = due.length - shared.length;
  const manyHomes = new Set(shared.map(({ home }) => home)).size > 1;
  const lines = shared.slice(0, mostLines).map(({ thing, title, home, day }) => {
    const values = { thing: oneLine(thing), title: oneLine(title), when: when(day) };
    return manyHomes ? t("lineAtHome", { ...values, home: oneLine(home) }) : t("line", values);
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
