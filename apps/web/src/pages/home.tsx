import { daysBetween, type Member } from "@app/contract";
import { Button, ButtonLink, DateCard, DateShelf, itemOf, Scene, SoftCard } from "@app/ui";
import { Link, Navigate, useLoaderData, useRouteContext, useSearch } from "@tanstack/react-router";
import { useTranslations } from "use-intl";
import { Heading, Page, PageTitle } from "../page.tsx";
import { ChooseBill } from "../parts/choose-bill.tsx";
import { Claim } from "../parts/claim.tsx";
import { hasRules, useDateName, useFinishLabel } from "../parts/date-name.ts";
import { useHouseholds } from "../parts/household.ts";
import { usePay } from "../parts/pay.tsx";
import { TourOffer, useTour } from "../parts/tour.tsx";
import { useToThing } from "../parts/to-thing.tsx";
import type { HomeDate, Together } from "../parts/together.ts";
import { usePrivate } from "../parts/private.ts";
import { Waiting } from "../parts/waiting.tsx";
import { askedFor, isLate, isUrgent, soonDays, useWords } from "../say.ts";

export function Home() {
  const waitingTitle = useTranslations("join")("waiting");
  const { session } = useRouteContext({ from: "__root__" });
  const data = useLoaderData({ from: "/" });
  const { tour } = useSearch({ from: "/" });
  if (!session) return null; // signed out in this moment, and the next page is on its way
  const { waiting, me } = session;
  if (!data?.overview) {
    if (waiting.length > 0)
      return (
        <Page title={waitingTitle}>
          <div className="mt-4 max-w-lg">
            <Waiting personId={me.id} homes={waiting} />
          </div>
        </Page>
      );
    return tour ? example : <FirstBill isFirst />;
  }
  const { late, needsDate, soon, next } = data.overview;
  if (!next && late.length + needsDate.length + soon.length === 0)
    return tour ? example : <FirstBill isFirst={false} />;
  return (
    <div className="grid gap-8">
      {!session.home && waiting.length > 0 && <Waiting personId={me.id} homes={waiting} />}
      <Attention overview={data.overview} members={data.members} />
    </div>
  );
}

// The tour needs something to point at.
const example = <Navigate to="/contoh" search={{ tour: true }} replace />;

function FirstBill({ isFirst }: { isFirst: boolean }) {
  const t = useTranslations("overview");
  const start = useTranslations("start");
  return (
    <Page title={t(isFirst ? "first" : "empty")}>
      <p className="mt-3 text-lg text-ink-quiet">{t(isFirst ? "firstText" : "emptyText")}</p>
      {isFirst && (
        <Link to="/contoh" className="mt-2 inline-flex min-h-11 items-center font-bold underline">
          {start("example")}
        </Link>
      )}
      <ChooseBill />
    </Page>
  );
}

function Attention({ overview, members }: { overview: Together; members: Member[] }) {
  const t = useTranslations("overview");
  const menu = useTranslations("menu");
  const words = useWords();
  const { days, late, needsDate, soon, next } = overview;
  const householdOf = useHouseholds(members);
  const pay = usePay({ days, householdOf });
  const { isPrivate, onlyMe } = usePrivate();
  const linkTo = useToThing();
  const { tour, start, later, isOffered } = useTour("home");

  const waiting = [...late, ...soon];
  const nearest =
    waiting.find((date) => isUrgent(date, days[date.homeId]!)) ?? waiting[0] ?? needsDate[0] ?? next!;
  const today = days[nearest.homeId]!;
  const isNear = nearest.day !== null && daysBetween(today, nearest.day) <= soonDays;
  const coming = waiting.filter((date) => date !== nearest);
  // Not the same bill again, one month later.
  const far =
    next && ![nearest, ...coming].some(({ schedule: { id } }) => id === next.schedule.id) ? next : null;
  const amount = askedFor(nearest);
  const nameOf = useDateName();
  const finishLabel = useFinishLabel();
  const thing = nameOf(nearest);
  const lead =
    isNear || nearest.day === null ? t("lead", { thing, when: words.when(nearest, today) }) : t("clear");
  const toThing = linkTo(nearest.homeId, nearest.thing.id);
  const household = householdOf(nearest.homeId);

  return (
    <div className="grid gap-6 md:gap-8">
      <div data-tour="first">
        <Scene
          item={itemOf(nearest.thing)}
          title={<PageTitle title={lead} tab={menu("home")} />}
          detail={[
            !isNear && nearest.day !== null
              ? t("clearText", { thing, day: words.day(nearest.day) })
              : amount === null
                ? // The name of a date with its own rule says it already.
                  !hasRules(nearest.thing) && nearest.schedule.title
                : t("asks", { title: nearest.schedule.title, amount: words.money(amount) }),
            isNear && household.several && household.whoFor(nearest),
            isPrivate(nearest.homeId) && onlyMe,
          ]
            .filter(Boolean)
            .join(". ")}
          // A third button would push the next dates off the screen of a small phone. A wide one follows, so that both are the same.
          more={isNear && household.several ? { label: t("details"), link: toThing } : undefined}
          actions={
            isNear ? (
              <>
                <Button look="scene" onClick={() => pay.ask(nearest)}>
                  {finishLabel(nearest)}
                </Button>
                <Claim homeId={nearest.homeId} date={nearest} household={household} look="scene-quiet" />
                {!household.several && (
                  <ButtonLink look="scene-quiet" link={toThing}>
                    {t("details")}
                  </ButtonLink>
                )}
              </>
            ) : (
              <ButtonLink look="scene" link={toThing}>
                {t("details")}
              </ButtonLink>
            )
          }
        />
      </div>
      {coming.length > 0 && (
        <section data-tour="next" className="grid gap-3">
          <Heading>{t("next")}</Heading>
          <DateShelf label={t("next")}>
            {coming.map((date) => (
              <ShelfCard key={date.id} date={date} late={isLate(date, days[date.homeId]!)} />
            ))}
          </DateShelf>
        </section>
      )}
      {isOffered && <TourOffer start={start} later={later} />}
      <section className="grid gap-3">
        {far && (
          <>
            <Heading>{t("later")}</Heading>
            <ul className="grid list-none grid-cols-2 gap-3 md:grid-cols-4">
              <SoftCard
                item={itemOf(far.thing)}
                name={nameOf(far)}
                detail={words.shortDay(far.day!)}
                link={linkTo(far.homeId, far.thing.id)}
              />
            </ul>
          </>
        )}
        <div>
          <ButtonLink look="quiet" icon="plus" link={<Link to="/add" />}>
            {t("addMore")}
          </ButtonLink>
        </div>
      </section>
      {pay.dialog}
      {tour}
    </div>
  );
}

function ShelfCard({ date, late }: { date: HomeDate; late: boolean }) {
  const { homeId, thing, day } = date;
  const nameOf = useDateName();
  const t = useTranslations("overview");
  const words = useWords();
  return (
    <DateCard
      item={itemOf(thing)}
      name={nameOf(date)}
      number={Number(day!.slice(8))}
      unit={late ? `${words.month(day!)}, ${t("late").toLowerCase()}` : words.month(day!)}
      link={useToThing()(homeId, thing.id)}
    />
  );
}
