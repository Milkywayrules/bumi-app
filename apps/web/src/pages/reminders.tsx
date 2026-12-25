import type { Message, Notice } from "@app/contract";
import { BillRow, ButtonLink, Empty, itemOf } from "@app/ui";
import { Link, useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { useDateName } from "../parts/date-name.ts";
import { usePrivate } from "../parts/private.ts";
import { PushOffer } from "../parts/push.tsx";
import { homeZone, isLate, phoneZone, todayAt, todayIn, useWords } from "../say.ts";
import { chooseHome } from "../session.ts";

/** The message of each day. To see it here is to have read it. */
export function Reminders() {
  const t = useTranslations("reminders");
  const words = useWords();
  const nameOf = useDateName();
  const { session } = useRouteContext({ from: "/inside" });
  const { items, notices, channels } = useLoaderData({ from: "/inside/reminders" });
  const today = todayIn(session.places[0]);
  useEffect(() => {
    for (const { id, readAt } of [...items, ...notices])
      // Without an answer it stays new, and the next visit tries again.
      if (readAt === null) void api.readMessage(id).catch(() => undefined);
  }, [items, notices]);
  const { isPrivate, labelOf } = usePrivate();
  const detailOf = (date: Message["dates"][number]) => {
    const how = date.status === "open" ? words.when(date, today) : t(date.status);
    const home = session.homes.length > 1 && session.homes.find(({ id }) => id === date.homeId);
    return home ? t("atHome", { home: home.name, how }) : how;
  };
  return (
    <Page title={t("title")}>
      {items.length > 0 && <p className="mt-3 text-ink-quiet">{t("text")}</p>}
      {items.length > 0 && <PushOffer channels={channels} />}
      {notices.length > 0 && <News notices={notices} />}
      {items.length + notices.length === 0 && (
        <div className="mt-6">
          <Empty face="asleep">{t("none")}</Empty>
        </div>
      )}
      <div className="mt-6 grid max-w-2xl gap-8">
        {items.map(({ id, day, readAt, dates }) => (
          <section key={id} className="grid gap-3">
            <div className="flex flex-wrap items-center gap-x-3">
              <Heading>{words.day(day)}</Heading>
              {readAt === null && (
                <span className="rounded-control bg-action px-2 py-0.5 font-bold text-on-action">
                  {t("new")}
                </span>
              )}
            </div>
            {dates.length === 0 && <p className="text-ink-quiet">{t("gone")}</p>}
            <ul className="grid list-none gap-2">
              {dates.map((date) => (
                <BillRow
                  key={date.id}
                  item={itemOf(date.thing)}
                  name={nameOf(date)}
                  detail={detailOf(date)}
                  state={isLate(date, today) ? "late" : undefined}
                  onlyMe={labelOf(date.homeId)}
                  link={
                    <Link
                      to="/things/$thingId"
                      params={{ thingId: date.thing.id }}
                      // The page of a bill shows only the chosen home.
                      search={isPrivate(date.homeId) ? { private: true } : {}}
                      onClick={() =>
                        !isPrivate(date.homeId) && date.homeId !== session.home?.id && chooseHome(date.homeId)
                      }
                    />
                  }
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}

/** News about the people at home. It has no day of its own, because it does not wait for the morning. */
function News({ notices }: { notices: Notice[] }) {
  const t = useTranslations("reminders");
  const words = useWords();
  const dayOf = (moment: string) => words.day(todayAt(phoneZone() ?? homeZone(), new Date(moment)));
  const toHome = ["welcome_home", "home_stays_open"];
  return (
    <section className="mt-6 grid max-w-2xl gap-3">
      <Heading>{t("news")}</Heading>
      <ul className="grid list-none gap-2">
        {notices.map(({ id, code, at, readAt, home, person, on }) => (
          <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card bg-raised p-3.5">
            <span className="grid flex-[1_1_12rem]">
              <span className={readAt === null ? "font-bold" : ""}>
                {t(`notices.${code}`, {
                  person: person ?? t("somebody"),
                  home: home?.name ?? t("thatHome"),
                  day: on ? dayOf(on) : "",
                })}
              </span>
              <span className="text-ink-quiet">{dayOf(at)}</span>
            </span>
            {home && code !== "no_longer_in_home" && (
              <ButtonLink
                look="quiet"
                link={
                  <Link
                    to={
                      toHome.includes(code)
                        ? "/"
                        : code === "home_is_closing"
                          ? "/settings"
                          : "/settings/people"
                    }
                    onClick={() => chooseHome(home.id)}
                  />
                }
              >
                {t(toHome.includes(code) ? "openHome" : code === "home_is_closing" ? "takeCopy" : "who")}
              </ButtonLink>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
