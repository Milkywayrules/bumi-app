import { BillRow, itemOf } from "@app/ui";
import { Link, useLoaderData, useRouteContext } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslations } from "use-intl";
import { api } from "../api.ts";
import { Heading, Page } from "../page.tsx";
import { isLate, todayIn, useWords } from "../say.ts";

/** The message of each day. To see it here is to have read it. */
export function Reminders() {
  const t = useTranslations("reminders");
  const words = useWords();
  const { session } = useRouteContext({ from: "/inside" });
  const { items } = useLoaderData({ from: "/inside/reminders" });
  const today = todayIn(session.home);
  useEffect(() => {
    for (const { id, readAt } of items)
      // Without an answer it stays new, and the next visit tries again.
      if (readAt === null) void api.readMessage(id).catch(() => undefined);
  }, [items]);
  return (
    <Page title={t("title")}>
      <p className="mt-3 text-ink-quiet">{t(items.length > 0 ? "text" : "none")}</p>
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
                  name={date.thing.name}
                  detail={date.status === "open" ? words.when(date.day, today) : t(date.status)}
                  state={isLate(date, today) ? "late" : undefined}
                  link={<Link to="/things/$thingId" params={{ thingId: date.thing.id }} />}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}
