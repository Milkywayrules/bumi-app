import { addDays, calendar as workDays, type Day, type DueDate } from "@app/contract";
import { BillRow, Button, ButtonLink, type DayMark, itemOf, MonthCalendar, type State } from "@app/ui";
import { Link, useLoaderData, useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { useLanguage } from "../language.tsx";
import { Heading, PageTitle } from "../page.tsx";
import { useDateName } from "../parts/date-name.ts";
import { usePrivate } from "../parts/private.ts";
import { useToThing } from "../parts/to-thing.tsx";
import { askedFor, isLate, useWords } from "../say.ts";

// The server works out the dates of a bill this far ahead, see docs/plan/data-model.md.
const daysAhead = 60;

export function Calendar() {
  const t = useTranslations("calendar");
  const words = useWords();
  const { locale } = useLanguage();
  const navigate = useNavigate();
  const { today, month, dates } = useLoaderData({ from: "/inside/calendar" });
  const { day } = useSearch({ from: "/inside/calendar" });
  const chosen = day ?? null;
  const { labelOf } = usePrivate();
  const linkTo = useToThing();
  const nameOf = useDateName();

  const say = (date: DueDate) => (date.status === "open" ? words.when(date.day, today) : t("paid"));
  const marks: Record<Day, DayMark[]> = {};
  for (const date of dates) {
    const state: State = date.status !== "open" ? "done" : isLate(date, today) ? "late" : "soon";
    (marks[date.day!] ??= []).push({
      item: itemOf(date.thing),
      state,
      text: `${nameOf(date)}, ${say(date)}`,
    });
  }
  const holidays = Object.fromEntries(
    [...workDays.holidays].filter((one) => one.startsWith(month)).map((one) => [one, t("holiday")]),
  );
  const shown = chosen ? dates.filter((date) => date.day === chosen) : dates;
  const go = (search: { month?: string; day?: Day }) =>
    void navigate({ to: "/calendar", search, replace: true, resetScroll: false });

  return (
    <div className="grid gap-6">
      {/* The month below says the same in large letters. */}
      <div className="sr-only">
        <PageTitle title={t("title")} />
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[1.5fr_1fr]">
        <MonthCalendar
          month={month}
          locale={locale}
          today={today}
          marks={marks}
          holidays={holidays}
          chosen={chosen}
          onChoose={(one) => go(one === chosen ? { month } : { day: one })}
          onMonth={(one) => go({ month: one })}
          labels={{ previous: t("previous"), next: t("next") }}
        />
        <section className="grid gap-3">
          <Heading>{chosen ? words.day(chosen) : t("everything")}</Heading>
          {chosen && holidays[chosen] && <p>{holidays[chosen]}</p>}
          {shown.length > 0 ? (
            <ul className="grid list-none gap-2">
              {shown.map((date) => {
                const amount = askedFor(date);
                return (
                  <BillRow
                    key={date.id}
                    item={itemOf(date.thing)}
                    name={nameOf(date)}
                    detail={chosen ? say(date) : `${words.day(date.day!)}, ${say(date)}`}
                    state={isLate(date, today) ? "late" : undefined}
                    {...(date.status === "open" && amount !== null && { amount: words.money(amount) })}
                    onlyMe={labelOf(date.homeId)}
                    link={linkTo(date.homeId, date.thing.id)}
                  />
                );
              })}
            </ul>
          ) : (
            <p className="text-ink-quiet">{t("none")}</p>
          )}
          {`${month}-28` > addDays(today, daysAhead) && <p className="text-ink-quiet">{t("far")}</p>}
          <div className="flex flex-wrap gap-2">
            {chosen && chosen >= today && (
              <ButtonLink look="quiet" icon="plus" link={<Link to="/add" search={{ on: chosen }} />}>
                {t("addHere")}
              </ButtonLink>
            )}
            {chosen && (
              <Button look="quiet" onClick={() => go({ month })}>
                {t("wholeMonth")}
              </Button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
