import { brand, type Locale, type noticeCodes } from "@app/contract";
import { allMessages } from "@app/messages/server";
import type { PoolClient } from "pg";
import { createFormatter, createTranslator } from "use-intl/core";
import type { PushMessage } from "../push/service.ts";
import type { ChatMessage } from "../telegram/bot.ts";
import { plain } from "../telegram/dates.ts";
import { harmless } from "./text.ts";

type News = {
  code: Exclude<(typeof noticeCodes)[number], "home_stays_open">;
  home: string;
  person: string | null;
  on: Date | null;
  /** Whether the reader is an owner of that home. */
  owns: boolean;
};

/**
 * The news of this row, or nothing when it is not true any more, or when this version has no words for it. An
 * email can wait for hours, and by then somebody can be let in, or gone.
 */
export async function newsOf(db: PoolClient, id: string): Promise<News | undefined> {
  // `mine` is the reader at that home, and `theirs` is whom the news is about.
  const { rows } = await db.query<News>(
    `select n.notice ->> 'code' as code, case when mine.left_at is null then h.name else old.name end as home, p.name as person, case when h.erase_after is null then (n.notice ->> 'on')::timestamptz else h.erase_after end as "on",
       mine.role = 'owner' as owns
     from app.delivery n
       join app.household h on h.id = (n.notice ->> 'home')::uuid
       join app.membership mine on mine.household_id = h.id and mine.person_id = n.person_id
       left join app.membership theirs on theirs.household_id = h.id and theirs.person_id = (n.notice ->> 'person')::uuid
       left join app.person p on p.id = theirs.person_id
       -- Whoever left reads the name of that moment, and not one from after it.
       left join lateral (select e.home_name as name from app.export e
         where e.person_id = n.person_id and e.household_id = h.id order by e.id desc limit 1) old on true
       cross join lateral (select mine.approved_at is not null and mine.left_at is null and h.deleted_at is null as lives) i
     where n.id = $1 and case n.notice ->> 'code'
       when 'wants_to_join' then lives and mine.role = 'owner' and theirs.approved_at is null and theirs.left_at is null and p.id is not null
       when 'welcome_home' then lives
       when 'no_longer_in_home' then mine.left_at is not null and old.name is not null
       when 'new_owner' then lives and theirs.role = 'owner' and theirs.left_at is null
       when 'ownership_claimed' then lives and exists (select from app.ownership_claim c
         where c.household_id = h.id and c.claimant_id = theirs.person_id and c.status = 'waiting')
       when 'claim_ended' then lives and mine.role = 'member' and not exists (select from app.ownership_claim c
         where c.household_id = h.id and c.claimant_id = mine.person_id and c.status = 'waiting')
       when 'took_over' then lives and mine.role = 'owner' and exists (select from app.ownership_claim c
         where c.household_id = h.id and c.claimant_id = theirs.person_id and c.status = 'done' and c.decided_at > now() - interval '30 days')
       when 'taken_back' then lives and mine.role = 'member'
       when 'home_is_closing' then mine.approved_at is not null and mine.left_at is null and h.erase_after > now()
       when 'you_are_owner' then lives and mine.role = 'owner'
       else false end`,
    [id],
  );
  return rows[0];
}

// That a home stays open is news only inside the app. As an email it could be the last word about a home that
// closes again after it.

type Words = { locale: Locale; timeZone: string; url: string };

async function wordsOf(
  { home, person, on }: News,
  { locale, timeZone }: Words,
  name: (text: string) => string,
) {
  const t = createTranslator({ locale, messages: allMessages[locale], namespace: "mail.news" });
  const values = {
    home: name(home),
    person: person ? name(person) : t("somebody"),
    day: on ? createFormatter({ locale }).dateTime(on, { dateStyle: "long", timeZone }) : "",
  };
  return { t, values };
}

/** The same news in a chat. How to end them stands in the settings and in the help of the bot. */
export async function chatOfNews(news: News, words: Words): Promise<ChatMessage> {
  const { t, values } = await wordsOf(news, words, plain);
  const link = t("open", { name: brand.name, url: `${words.url}/reminders` });
  return { text: `${t(`${news.code}.text`, values)}\n\n${link}`, buttons: [] };
}

/** The same news in a browser. The screen shows it in two parts. */
export async function pushOfNews(news: News, words: Words): Promise<PushMessage> {
  const { t, values } = await wordsOf(news, words, harmless);
  return {
    title: t(`${news.code}.subject`),
    body: t(`${news.code}.text`, values),
    url: `${words.url}/reminders`,
  };
}

/** An email with one piece of news. The names stand only inside, because a locked phone may show the subject. */
export async function textOfNews(
  news: News,
  { stopUrl, ...words }: Words & { stopUrl: string },
): Promise<{ subject: string; text: string }> {
  const { t, values } = await wordsOf(news, words, harmless);
  const { code } = news;
  return {
    subject: t(`${code}.subject`),
    text: [
      t(`${code}.text`, values),
      t("open", { name: brand.name, url: `${words.url}/reminders` }),
      t("stop", { url: stopUrl }),
    ].join("\n\n"),
  };
}
